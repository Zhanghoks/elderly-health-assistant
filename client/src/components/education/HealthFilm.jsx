import React, { useEffect, useState } from 'react';

const films = {
  glucose: {
    title: '测量空腹血糖的注意事项（荆州市中医医院官方科普）',
    src: '/media/blood-glucose-guide.mp4',
    sourceLabel: '来源：湖北省卫生健康委员会 · 荆州市中医医院',
    sourceUrl: 'https://wjw.hubei.gov.cn/mas/openapi/pages.do?method=exPlay&appKey=gov&id=63568&autoPlay=false',
    metaLabel: '医院中文科普 · 中文要点提示 · 可暂停和全屏观看',
    steps: [
      '空腹血糖测量通常需禁食 8–12 小时，具体遵循医嘱与检验要求。',
      '测量前一天保持正常饮食，不要刻意多吃、少吃或不吃。',
      '测量前避免剧烈运动，保持正常作息，减少其他因素对结果的影响。',
      '按医嘱用药，不自行停药或改药；测量前主动说明用药情况。',
      '洗净并擦干双手，按血糖仪说明操作，记录测量时间和结果。',
    ],
  },
  'blood-pressure': {
    title: '如何正确测量血压（湖北省卫生健康委员会官方科普）',
    src: '/media/blood-pressure-guide.mp4',
    sourceLabel: '来源：湖北省卫生健康委员会官方科普',
    sourceUrl: 'https://wjw.hubei.gov.cn/mas/openapi/pages.do?method=exPlay&appKey=gov&id=76276&autoPlay=false',
    metaLabel: '中文专家科普 · 同步要点提示 · 可暂停和全屏观看',
    portrait: true,
    sideBadge: '卫健委官方科普',
    sideTitle: '跟着视频，看懂五个测量要点',
    steps: [
      '测量前安静休息至少 5 分钟，坐在有靠背的椅子上放松。',
      '袖带包在裸露上臂，下缘距肘窝约 2–3 厘米，松紧适宜。',
      '双脚平放，手臂自然支撑并与心脏同高，开始测量。',
      '测量过程中保持安静，不说话、不移动，等待读数稳定。',
      '记录日期、时间和读数；明显异常或伴不适时及时就医。',
    ],
  },
};

const HealthFilm = ({ type }) => {
  const film = films[type] || films['blood-pressure'];
  const filmUrl = `${import.meta.env.BASE_URL}${film.src.replace(/^\//, '')}`;
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setCurrentTime(0);
    setDuration(0);
    setHasError(false);
  }, [type]);

  const stepIndex = duration > 0
    ? Math.min(Math.floor((currentTime / duration) * film.steps.length), film.steps.length - 1)
    : 0;

  return (
    <div className="health-film">
      <div className={`health-film__frame${film.portrait ? ' health-film__frame--portrait' : ''}`}>
        <div className="health-film__video-wrap">
          <video
            key={film.src}
            controls
            playsInline
            preload="metadata"
            src={filmUrl}
            aria-label={film.title}
            onLoadedMetadata={(event) => setDuration(event.currentTarget.duration)}
            onTimeUpdate={(event) => setCurrentTime(event.currentTarget.currentTime)}
            onError={() => setHasError(true)}
          >
            您的浏览器不支持视频播放，请通过下方来源链接观看。
          </video>
          {hasError && <p className="health-film__error" role="alert">视频暂时无法载入，请检查网络或稍后重试。</p>}
        </div>
        {film.portrait && (
          <aside className="health-film__side" aria-label="同步观看要点">
            <span className="health-film__side-badge">{film.sideBadge}</span>
            <h4>{film.sideTitle}</h4>
            <p>视频播放到对应步骤时，这里会同步高亮。</p>
            <ol>
              {film.steps.map((step, index) => (
                <li key={step} className={index === stepIndex ? 'is-current' : ''} aria-current={index === stepIndex ? 'step' : undefined}>
                  <span>{index + 1}</span>
                  <p>{step}</p>
                </li>
              ))}
            </ol>
          </aside>
        )}
      </div>
      <p className="film-current-caption" aria-live="polite">
        {currentTime > 0 ? film.steps[stepIndex] : `播放视频后，这里会分步显示中文提示：${film.steps[0]}`}
      </p>
      <div className="film-meta">
        <span>{film.metaLabel}</span>
        <a href={film.sourceUrl} target="_blank" rel="noreferrer">{film.sourceLabel}</a>
      </div>
    </div>
  );
};

export default HealthFilm;
