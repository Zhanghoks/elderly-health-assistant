"""BGE-large-zh 本地嵌入服务与 MongoDB 批量向量化工具。

模型：BAAI/bge-large-zh-v1.5（1024 维，最长 512 token）
设备：默认自动检测 CUDA，可用 EMBEDDING_DEVICE=cpu/cuda 显式指定。

用法（在仓库根目录）：
  .venv/Scripts/python server/python/embedding_service.py --self-test
  .venv/Scripts/python server/python/embedding_service.py --serve
  .venv/Scripts/python server/python/embedding_service.py --vectorize --scope=authority --limit=48
"""

import argparse
import json
import os
import time
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

import numpy as np
import torch
import torch.nn.functional as F
from transformers import AutoModel, AutoTokenizer

MODEL_NAME = "BAAI/bge-large-zh-v1.5"
MODEL_PATH = Path(__file__).resolve().parents[1] / ".cache" / "models" / "bge-large-zh-v1.5"
QUERY_INSTRUCTION = "为这个句子生成表示以用于检索相关文章："


def resolve_device():
    requested = os.getenv("EMBEDDING_DEVICE", "auto").lower()
    if requested == "cuda" and not torch.cuda.is_available():
        raise RuntimeError("EMBEDDING_DEVICE=cuda，但 PyTorch 当前检测不到 CUDA")
    if requested not in {"auto", "cpu", "cuda"}:
        raise ValueError("EMBEDDING_DEVICE 仅支持 auto / cpu / cuda")
    return "cuda" if requested == "auto" and torch.cuda.is_available() else requested.replace("auto", "cpu")


class Embedder:
    def __init__(self):
        if not (MODEL_PATH / "model.safetensors").exists():
            raise FileNotFoundError(f"模型尚未下载完整：{MODEL_PATH}")
        self.device_name = resolve_device()
        self.device = torch.device(self.device_name)
        self.tokenizer = AutoTokenizer.from_pretrained(MODEL_PATH, local_files_only=True)
        self.model = AutoModel.from_pretrained(MODEL_PATH, local_files_only=True)
        self.model.to(self.device).eval()

    @property
    def device_info(self):
        info = {"device": self.device_name}
        if self.device_name == "cuda":
            info["gpu"] = torch.cuda.get_device_name(0)
        return info

    def embed(self, texts, query=False):
        if not isinstance(texts, list) or not texts:
            raise ValueError("texts 必须是非空字符串数组")
        if len(texts) > 64:
            raise ValueError("单次最多处理 64 条文本")
        cleaned = [str(text).strip() for text in texts]
        if any(not text for text in cleaned):
            raise ValueError("不能对空文本生成向量")
        if query:
            cleaned = [QUERY_INSTRUCTION + text for text in cleaned]

        encoded = self.tokenizer(
            cleaned,
            padding=True,
            truncation=True,
            max_length=512,
            return_tensors="pt",
        ).to(self.device)
        with torch.inference_mode():
            output = self.model(**encoded)
            # BGE 使用 CLS 向量并归一化，之后点积即余弦相似度。
            vectors = F.normalize(output.last_hidden_state[:, 0], p=2, dim=1)
        return vectors.cpu().numpy().astype(np.float32)


def self_test(embedder):
    query = "老年人每天应该喝多少水？"
    passages = [
        "老年人应主动少量多次饮水，每天饮水1500至1700毫升。",
        "心肌梗死发作时立即拨打120，不要自行前往医院。",
    ]
    query_vector = embedder.embed([query], query=True)[0]
    passage_vectors = embedder.embed(passages)
    scores = np.dot(passage_vectors, query_vector)
    print(json.dumps({
        "model": MODEL_NAME,
        **embedder.device_info,
        "dimensions": int(query_vector.shape[0]),
        "water_similarity": round(float(scores[0]), 4),
        "heart_similarity": round(float(scores[1]), 4),
    }, ensure_ascii=False))
    if query_vector.shape[0] != 1024 or scores[0] <= scores[1]:
        raise RuntimeError("向量维度或语义相似度方向不符合预期")
    print("✅ 中文嵌入模型自测通过")


def vectorize(embedder, args):
    from pymongo import MongoClient, UpdateOne

    client = MongoClient(os.getenv("MONGODB_URI", "mongodb://localhost:27017/elderly_health_assistant"))
    collection = client.get_default_database().knowledges
    filters = {}
    if args.scope == "authority":
        filters["authority"] = {"$gte": 2}
    if not args.force:
        filters["embeddingModel"] = {"$ne": MODEL_NAME}
    if args.limit > 0:
        cursor = collection.find(filters, {"title": 1, "content": 1, "tags": 1}).limit(args.limit)
    else:
        cursor = collection.find(filters, {"title": 1, "content": 1, "tags": 1})

    pending = []
    processed = 0
    started = time.monotonic()

    def flush():
        nonlocal pending, processed
        if not pending:
            return
        texts = [
            f"{doc.get('title', '')} {' '.join(doc.get('tags', []))} {doc.get('content', '')}".strip()
            for doc in pending
        ]
        vectors = embedder.embed(texts)
        now = datetime.now(timezone.utc)
        operations = [
            UpdateOne(
                {"_id": doc["_id"]},
                {"$set": {
                    "embedding": vector.tolist(),
                    "embeddingModel": MODEL_NAME,
                    "embeddingDimensions": int(vector.shape[0]),
                    "embeddingAt": now,
                }},
            )
            for doc, vector in zip(pending, vectors)
        ]
        collection.bulk_write(operations, ordered=True)
        processed += len(pending)
        pending = []
        print(f"向量化进度：{processed} 条｜耗时 {time.monotonic() - started:.1f} 秒", flush=True)

    for doc in cursor:
        pending.append(doc)
        if len(pending) >= args.batch_size:
            flush()
    flush()
    total = collection.count_documents({"embeddingModel": MODEL_NAME, "embeddingDimensions": 1024})
    print(f"✅ 本次写入 {processed} 条｜库内有效向量共 {total} 条｜设备 {embedder.device_name}")
    client.close()


def serve(embedder, host, port):
    class Handler(BaseHTTPRequestHandler):
        def send_json(self, status, payload):
            body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            if self.path == "/health":
                self.send_json(200, {"ready": True, "model": MODEL_NAME, "dimensions": 1024, **embedder.device_info})
            else:
                self.send_json(404, {"error": "not found"})

        def do_POST(self):
            if self.path != "/embed":
                self.send_json(404, {"error": "not found"})
                return
            try:
                length = int(self.headers.get("Content-Length", "0"))
                payload = json.loads(self.rfile.read(length).decode("utf-8"))
                vectors = embedder.embed(payload.get("texts"), query=bool(payload.get("query")))
                self.send_json(200, {
                    "embeddings": vectors.tolist(),
                    "model": MODEL_NAME,
                    "dimensions": 1024,
                    **embedder.device_info,
                })
            except Exception as error:
                self.send_json(400, {"error": str(error)})

        def log_message(self, format, *args):
            # 不记录健康咨询正文，只保留请求状态。
            print(f"嵌入服务：{format % args}", flush=True)

    server = HTTPServer((host, port), Handler)
    print(f"嵌入服务已启动：http://{host}:{port}｜{MODEL_NAME}｜{embedder.device_info}", flush=True)
    server.serve_forever()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--self-test", action="store_true")
    parser.add_argument("--serve", action="store_true")
    parser.add_argument("--vectorize", action="store_true")
    parser.add_argument("--scope", choices=["authority", "all"], default="authority")
    parser.add_argument("--limit", type=int, default=0)
    parser.add_argument("--batch-size", type=int, default=8)
    parser.add_argument("--force", action="store_true")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()
    if not (args.self_test or args.serve or args.vectorize):
        parser.error("请指定 --self-test / --serve / --vectorize")

    embedder = Embedder()
    print(json.dumps({"model": MODEL_NAME, **embedder.device_info}, ensure_ascii=False), flush=True)
    if args.self_test:
        self_test(embedder)
    if args.vectorize:
        vectorize(embedder, args)
    if args.serve:
        serve(embedder, args.host, args.port)


if __name__ == "__main__":
    main()
