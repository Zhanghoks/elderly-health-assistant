import { useCallback, useEffect, useRef, useState } from 'react';
import { message } from 'antd';
import request from '../../api/request';
import { getToken } from '../../utils/storage';
import {
  MAX_RECORDING_SECONDS,
  canUseOfficialRecording,
  convertRecordingToWav,
  pickRecorderMimeType
} from '../../utils/audioEncoding';
import { splitSpeechSegments } from '../../utils/speechSegments';

const getRecognitionConstructor = () => {
  if (typeof window === 'undefined') return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
};

// 播报正文，不朗读 Markdown、链接、表情和整段检索来源。
export const prepareSpeechText = (text) => String(text || '')
  .replace(/\n?【本次检索来源】[\s\S]*$/m, '')
  .replace(/https?:\/\/\S+/g, '')
  .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
  .replace(/[*_`#>]/g, '')
  .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
  .replace(/[ \t]+/g, ' ')
  .replace(/\n{3,}/g, '\n\n')
  .trim();

const selectChineseVoice = (voices) => {
  const chineseVoices = voices.filter((voice) => voice.lang.toLowerCase().replace('_', '-').startsWith('zh'));
  return chineseVoices.find((voice) => /xiaoxiao|xiaoyi|yunjian|tingting|huihui|yaoyao/i.test(voice.name))
    || chineseVoices.find((voice) => voice.lang.toLowerCase().replace('_', '-') === 'zh-cn')
    || chineseVoices[0]
    || null;
};

const recognitionErrors = {
  'not-allowed': '无法使用麦克风。请在浏览器地址栏中允许麦克风权限后重试。',
  'service-not-allowed': '浏览器已禁止语音识别服务，请检查浏览器权限设置。',
  'audio-capture': '没有检测到可用麦克风，请检查设备连接。',
  'no-speech': '没有听清您的声音，请靠近麦克风后再试一次。',
  network: '语音识别网络连接失败，请稍后重试或直接输入文字。',
  aborted: ''
};

const microphoneErrorMessage = (error) => {
  if (['NotAllowedError', 'SecurityError'].includes(error?.name)) {
    return '无法使用麦克风。请在浏览器地址栏中允许麦克风权限后重试，或直接用键盘输入。';
  }
  if (['NotFoundError', 'DevicesNotFoundError'].includes(error?.name)) {
    return '没有检测到可用麦克风，请检查设备连接或直接输入文字。';
  }
  if (error?.name === 'NotReadableError') {
    return '麦克风暂时被其他程序占用，请关闭占用后重试或直接输入文字。';
  }
  return '麦克风暂时无法启动，请稍后重试或直接输入文字。';
};

const useSpeechAssistant = ({ inputValue, setInputValue }) => {
  const [isListening, setIsListening] = useState(false);
  const [isRecognizing, setIsRecognizing] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [officialAsr, setOfficialAsr] = useState({
    available: false,
    provider: null,
    engine: null
  });
  const [speakingId, setSpeakingId] = useState(null);
  const [speechProvider, setSpeechProvider] = useState(null);
  const [autoSpeak, setAutoSpeak] = useState(false);
  const recognitionRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const recordingTimerRef = useRef(null);
  const recordingStartRef = useRef(false);
  const isRecognizingRef = useRef(false);
  const inputValueRef = useRef(inputValue);
  inputValueRef.current = inputValue;
  const baseInputRef = useRef('');
  const speechTaskRef = useRef(0);
  const audioRef = useRef(null);
  const speechAbortRef = useRef(null);
  const audioUrlRef = useRef(null);
  const playbackWaitRef = useRef(null);
  const neuralWarningShownRef = useRef(false);
  const mountedRef = useRef(true);

  const systemSpeechSupported = typeof window !== 'undefined'
    && Boolean(window.speechSynthesis)
    && typeof window.SpeechSynthesisUtterance === 'function';
  const audioSupported = typeof window !== 'undefined' && typeof window.Audio === 'function';
  const speechSupported = audioSupported || systemSpeechSupported;
  const browserRecognitionSupported = Boolean(getRecognitionConstructor());
  const officialRecognitionSupported = officialAsr.available && canUseOfficialRecording();
  const recognitionSupported = officialRecognitionSupported || browserRecognitionSupported;

  useEffect(() => {
    let cancelled = false;
    request.get('/api/speech/capabilities')
      .then((response) => {
        if (cancelled) return;
        const data = response.data?.data || {};
        setOfficialAsr({
          available: Boolean(data.available),
          provider: data.provider || null,
          engine: data.engine || null
        });
      })
      .catch(() => {
        if (!cancelled) setOfficialAsr({ available: false, provider: null, engine: null });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const clearAudio = useCallback(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.onended = null;
      audio.onerror = null;
      audio.pause();
    }
    audioRef.current = null;
    if (audioUrlRef.current) {
      window.URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    if (playbackWaitRef.current) {
      const finish = playbackWaitRef.current;
      playbackWaitRef.current = null;
      finish();
    }
  }, []);

  const stopSpeaking = useCallback(() => {
    speechTaskRef.current += 1;
    if (speechAbortRef.current) {
      speechAbortRef.current.abort();
      speechAbortRef.current = null;
    }
    clearAudio();
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
    setSpeakingId(null);
    setSpeechProvider(null);
  }, [clearAudio]);

  const stopRecordingStream = useCallback(() => {
    if (recordingTimerRef.current) {
      clearTimeout(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    const stream = mediaStreamRef.current;
    if (stream) {
      stream.getTracks().forEach((track) => {
        try { track.stop(); } catch (error) { /* noop */ }
      });
      mediaStreamRef.current = null;
    }
  }, []);

  const startBrowserRecognition = useCallback(({ reuseBase = false } = {}) => {
    const Recognition = getRecognitionConstructor();
    if (!Recognition) {
      message.warning('当前浏览器不支持语音输入，请使用最新版 Edge 或 Chrome，或直接输入文字。');
      return;
    }
    if (recognitionRef.current) return;

    stopSpeaking();
    if (!reuseBase) baseInputRef.current = inputValueRef.current.trim();
    const recognition = new Recognition();
    recognition.lang = 'zh-CN';
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    recognition.onresult = (event) => {
      let finalText = '';
      let interim = '';
      for (let index = 0; index < event.results.length; index += 1) {
        const transcript = event.results[index][0]?.transcript || '';
        if (event.results[index].isFinal) finalText += transcript;
        else interim += transcript;
      }
      const recognizedText = `${finalText}${interim}`.trim();
      setInterimText(interim);
      setInputValue([baseInputRef.current, recognizedText].filter(Boolean).join(' '));
    };

    recognition.onerror = (event) => {
      const errorMessage = recognitionErrors[event.error] || '语音识别未完成，请再试一次或直接输入文字。';
      if (errorMessage) message.warning(errorMessage);
    };

    recognition.onend = () => {
      if (recognitionRef.current === recognition) recognitionRef.current = null;
      setIsListening(false);
      setIsRecognizing(false);
      setInterimText('');
    };

    try {
      recognitionRef.current = recognition;
      recognition.start();
      setIsListening(true);
      setIsRecognizing(false);
      setInterimText('');
    } catch (error) {
      recognitionRef.current = null;
      setIsListening(false);
      message.warning('麦克风暂时无法启动，请稍后重试或直接输入文字。');
    }
  }, [setInputValue, stopSpeaking]);

  const fallbackToBrowser = useCallback((warningText) => {
    if (!mountedRef.current) return;
    if (browserRecognitionSupported) {
      if (warningText) message.warning(warningText);
      startBrowserRecognition({ reuseBase: true });
      return;
    }
    message.warning(warningText || '语音识别暂时不可用，请直接输入文字。');
  }, [browserRecognitionSupported, startBrowserRecognition]);

  const startOfficialRecognition = useCallback(async () => {
    if (!officialRecognitionSupported) return false;
    if (recognitionRef.current || mediaRecorderRef.current || isRecognizingRef.current) return true;
    if (recordingStartRef.current) return true;

    recordingStartRef.current = true;
    stopSpeaking();
    baseInputRef.current = inputValueRef.current.trim();

    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        }
      });
    } catch (error) {
      recordingStartRef.current = false;
      if (mountedRef.current) message.warning(microphoneErrorMessage(error));
      return true;
    }
    recordingStartRef.current = false;
    if (!mountedRef.current) {
      stream.getTracks().forEach((track) => { try { track.stop(); } catch (error) { /* noop */ } });
      return true;
    }

    let recorder;
    try {
      const mimeType = pickRecorderMimeType();
      recorder = new window.MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    } catch (error) {
      stream.getTracks().forEach((track) => { try { track.stop(); } catch (trackError) { /* noop */ } });
      message.warning('当前浏览器不支持官方语音识别的录音格式，请使用文字输入。');
      return false;
    }

    const chunks = [];
    mediaRecorderRef.current = recorder;
    mediaStreamRef.current = stream;

    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size) chunks.push(event.data);
    };

    recorder.onerror = () => {
      stopRecordingStream();
      mediaRecorderRef.current = null;
      if (!mountedRef.current) return;
      setIsListening(false);
      setIsRecognizing(false);
      setInterimText('');
      message.warning('录音过程中出现问题，请再试一次或直接输入文字。');
    };

    recorder.onstop = async () => {
      stopRecordingStream();
      mediaRecorderRef.current = null;
      if (!mountedRef.current) return;
      setIsListening(false);
      setInterimText('');
      if (!chunks.length) {
        fallbackToBrowser('没有录到有效声音，已切换为浏览器识别。');
        return;
      }

      isRecognizingRef.current = true;
      setIsRecognizing(true);
      let fallbackWarning = '';
      try {
        const sourceBlob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        const wavBlob = await convertRecordingToWav(sourceBlob);
        const response = await request.post('/api/speech/recognize', wavBlob, {
          headers: { 'Content-Type': 'audio/wav' },
          timeout: 45000
        });
        const text = String(response.data?.data?.text || '').trim();
        if (!text) throw new Error('EMPTY_TRANSCRIPT');
        if (!mountedRef.current) return;
        setInputValue([baseInputRef.current, text].filter(Boolean).join(' '));
      } catch (error) {
        const errorCode = error.response?.data?.error_code;
        if (errorCode === 'ASR_EMPTY_TRANSCRIPT') {
          message.warning('没有听清您的语音，请靠近麦克风再试一次。');
        } else if (errorCode === 'AUDIO_TOO_SHORT') {
          message.warning('说话时间太短，请完整说一句后再试。');
        } else {
          fallbackWarning = '官方语音识别暂时不可用，已切换为浏览器识别。';
        }
      } finally {
        isRecognizingRef.current = false;
        if (mountedRef.current) setIsRecognizing(false);
      }

      if (fallbackWarning) fallbackToBrowser(fallbackWarning);
    };

    try {
      recorder.start();
      setIsListening(true);
      setIsRecognizing(false);
      setInterimText('');
      recordingTimerRef.current = setTimeout(() => {
        if (mediaRecorderRef.current?.state === 'recording') mediaRecorderRef.current.stop();
      }, MAX_RECORDING_SECONDS * 1000);
    } catch (error) {
      mediaRecorderRef.current = null;
      stopRecordingStream();
      fallbackToBrowser('麦克风暂时无法启动，已切换为浏览器识别。');
    }
    return true;
  }, [
    fallbackToBrowser,
    officialRecognitionSupported,
    stopRecordingStream,
    stopSpeaking
  ]);

  const startListening = useCallback(() => {
    if (recognitionRef.current || mediaRecorderRef.current || isRecognizingRef.current) return;
    if (officialRecognitionSupported) {
      startOfficialRecognition().then((handled) => {
        if (!handled && mountedRef.current) startBrowserRecognition();
      });
      return;
    }
    startBrowserRecognition();
  }, [officialRecognitionSupported, startBrowserRecognition, startOfficialRecognition]);

  const stopListening = useCallback(() => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
      return;
    }
    const recognition = recognitionRef.current;
    if (recognition) recognition.stop();
  }, []);

  const speakWithSystem = useCallback((speechText, id, taskId) => {
    if (!systemSpeechSupported || speechTaskRef.current !== taskId) return false;
    try {
      const utterance = new window.SpeechSynthesisUtterance(speechText);
      const voice = selectChineseVoice(window.speechSynthesis.getVoices());
      if (voice) utterance.voice = voice;
      utterance.lang = voice?.lang || 'zh-CN';
      utterance.rate = 0.88;
      utterance.pitch = 1;
      utterance.volume = 1;
      utterance.onend = () => {
        if (speechTaskRef.current === taskId) {
          setSpeakingId(null);
          setSpeechProvider(null);
        }
      };
      utterance.onerror = (event) => {
        if (speechTaskRef.current !== taskId) return;
        setSpeakingId(null);
        setSpeechProvider(null);
        if (!['interrupted', 'canceled'].includes(event.error)) {
          message.warning('这次语音播报未能完成，请再试一次。');
        }
      };
      setSpeakingId(id);
      setSpeechProvider('system');
      window.speechSynthesis.speak(utterance);
      return true;
    } catch (error) {
      return false;
    }
  }, [systemSpeechSupported]);

  const speak = useCallback(async (text, id) => {
    if (!speechSupported) {
      message.warning('当前浏览器不支持语音播报，您仍可阅读文字回答。');
      return;
    }
    const speechText = prepareSpeechText(text);
    if (!speechText) return;

    stopSpeaking();
    const taskId = speechTaskRef.current;
    setSpeakingId(id);
    setSpeechProvider(audioSupported ? 'neural' : 'system');

    const fallbackToSystem = () => {
      if (speechTaskRef.current !== taskId) return;
      clearAudio();
      if (!neuralWarningShownRef.current) {
        neuralWarningShownRef.current = true;
        message.warning('自然语音暂时不可用，已切换为系统语音。');
      }
      if (!speakWithSystem(speechText, id, taskId)) {
        setSpeakingId(null);
        setSpeechProvider(null);
        message.warning('暂时无法播放语音，请阅读文字回答。');
      }
    };

    if (!audioSupported) {
      fallbackToSystem();
      return;
    }

    const fetchSegment = async (segment) => {
      const response = await request.post('/api/speech/synthesize',
        { text: segment },
        { responseType: 'blob', timeout: 40000 });
      return response.data instanceof Blob
        ? response.data
        : new Blob([response.data], { type: 'audio/mpeg' });
    };

    const canStreamPlayback = () => (
      typeof window.MediaSource === 'function'
      && window.MediaSource.isTypeSupported('audio/mpeg')
      && typeof fetch === 'function'
    );

    const fetchSegmentStream = async (segment) => {
      const controller = new AbortController();
      speechAbortRef.current = controller;
      const token = getToken();
      const response = await fetch('/api/speech/synthesize', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: JSON.stringify({ text: segment, stream: true }),
        signal: controller.signal
      });
      if (!response.ok || !response.body) {
        throw new Error('stream synthesis failed');
      }
      const type = response.headers.get('content-type') || '';
      if (!type.includes('audio/mpeg')) {
        throw new Error('stream synthesis returned non-audio');
      }
      return response;
    };

    const playStream = (response) => new Promise((resolve, reject) => {
      clearAudio();
      const mediaSource = new window.MediaSource();
      const audioUrl = window.URL.createObjectURL(mediaSource);
      audioUrlRef.current = audioUrl;
      const audio = new window.Audio(audioUrl);
      audioRef.current = audio;
      let settled = false;
      let openTimer = 0;
      const finish = (error) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(openTimer);
        if (playbackWaitRef.current === finish) playbackWaitRef.current = null;
        if (error) reject(error);
        else resolve();
      };
      playbackWaitRef.current = () => finish();
      audio.onended = () => finish();
      audio.onerror = () => finish(new Error('audio playback failed'));

      // 测试环境里的假 Audio 不会加载媒体，MediaSource 也就不会触发 sourceopen。
      // 真实浏览器会很快打开；超时后改回整段音频播放，避免一直等不到出声。
      let sourceOpened = false;
      openTimer = window.setTimeout(() => {
        if (!sourceOpened && !settled) finish(new Error('media source did not open'));
      }, 1200);

      mediaSource.addEventListener('sourceopen', () => {
        sourceOpened = true;
        window.clearTimeout(openTimer);
        let sourceBuffer;
        try {
          sourceBuffer = mediaSource.addSourceBuffer('audio/mpeg');
        } catch (error) {
          finish(error);
          return;
        }
        const queue = [];
        let readingDone = false;
        let started = false;
        const pump = () => {
          if (settled || sourceBuffer.updating || queue.length === 0) {
            if (!settled && readingDone && !sourceBuffer.updating && queue.length === 0 && mediaSource.readyState === 'open') {
              try { mediaSource.endOfStream(); } catch (error) { /* 流已结束时忽略 */ }
            }
            return;
          }
          sourceBuffer.appendBuffer(queue.shift());
        };
        sourceBuffer.addEventListener('updateend', () => {
          if (!started) {
            started = true;
            Promise.resolve(audio.play()).catch((error) => finish(error));
          }
          pump();
        });
        (async () => {
          const reader = response.body.getReader();
          try {
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              if (settled) {
                await reader.cancel();
                return;
              }
              if (value && value.byteLength) queue.push(value);
              pump();
            }
            readingDone = true;
            pump();
          } catch (error) {
            if (!settled) finish(error);
          }
        })();
      }, { once: true });
    });

    const playBlob = (blob) => new Promise((resolve, reject) => {
      clearAudio();
      const audioUrl = window.URL.createObjectURL(blob);
      audioUrlRef.current = audioUrl;
      const audio = new window.Audio(audioUrl);
      audioRef.current = audio;
      let settled = false;
      const finish = (error) => {
        if (settled) return;
        settled = true;
        if (playbackWaitRef.current === finish) playbackWaitRef.current = null;
        if (error) reject(error);
        else resolve();
      };
      playbackWaitRef.current = () => finish();
      audio.onended = () => finish();
      audio.onerror = () => finish(new Error('audio playback failed'));
      Promise.resolve(audio.play()).catch((error) => finish(error));
    });

    try {
      const segments = splitSpeechSegments(speechText);
      const streamFirst = canStreamPlayback();
      let pending = streamFirst ? null : fetchSegment(segments[0]);
      let streamed = null;
      if (streamFirst) {
        try {
          streamed = await fetchSegmentStream(segments[0]);
        } catch (error) {
          if (speechTaskRef.current !== taskId) return;
          streamed = null;
          pending = fetchSegment(segments[0]);
        }
      }
      for (let index = 0; index < segments.length; index += 1) {
        if (index === 0 && streamed) {
          if (segments.length > 1) {
            pending = fetchSegment(segments[1]);
            pending.catch(() => {});
          }
          try {
            await playStream(streamed);
          } catch (error) {
            if (speechTaskRef.current !== taskId) return;
            let blob = null;
            try {
              // 流已经拿到但浏览器没有接上 MediaSource 时，直接用这份音频播放，避免再请求一次。
              blob = await streamed.blob();
            } catch (blobError) {
              blob = null;
            }
            if (!blob || blob.size < 1000) blob = await fetchSegment(segments[0]);
            if (speechTaskRef.current !== taskId) return;
            await playBlob(blob);
          }
          if (speechTaskRef.current !== taskId) return;
          continue;
        }
        const blob = await pending;
        if (speechTaskRef.current !== taskId) return;
        if (index + 1 < segments.length) {
          pending = fetchSegment(segments[index + 1]);
          pending.catch(() => {});
        }
        await playBlob(blob);
        if (speechTaskRef.current !== taskId) return;
      }
      clearAudio();
      setSpeakingId(null);
      setSpeechProvider(null);
    } catch (error) {
      fallbackToSystem();
    }
  }, [audioSupported, clearAudio, speakWithSystem, speechSupported, stopSpeaking]);

  const changeAutoSpeak = useCallback((enabled) => {
    setAutoSpeak(enabled);
    if (!enabled) stopSpeaking();
  }, [stopSpeaking]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      const recorder = mediaRecorderRef.current;
      if (recorder) {
        recorder.ondataavailable = null;
        recorder.onstop = null;
        recorder.onerror = null;
        if (recorder.state !== 'inactive') {
          try { recorder.stop(); } catch (error) { /* noop */ }
        }
        mediaRecorderRef.current = null;
      }
      recordingStartRef.current = false;
      isRecognizingRef.current = false;
      stopRecordingStream();
      const recognition = recognitionRef.current;
      if (recognition) {
        recognition.onend = null;
        recognition.onresult = null;
        recognition.onerror = null;
        recognition.abort();
        recognitionRef.current = null;
      }
      speechTaskRef.current += 1;
      clearAudio();
      if (window.speechSynthesis) window.speechSynthesis.cancel();
    };
  }, [clearAudio, stopRecordingStream]);

  return {
    isListening,
    isRecognizing,
    interimText,
    recognitionSupported,
    officialRecognitionSupported,
    startListening,
    stopListening,
    speechSupported,
    speechProvider,
    speakingId,
    autoSpeak,
    changeAutoSpeak,
    speak,
    stopSpeaking
  };
};

export default useSpeechAssistant;
