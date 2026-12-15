import React, { useEffect, useRef, useState } from 'react';
import { PauseOutlined, PlayCircleOutlined, SoundOutlined, StopOutlined } from '@ant-design/icons';
import SuccessAnimation from '../common/SuccessAnimation';

const TOTAL_SECONDS = 30;

const BreathingExercise = () => {
  const [elapsed, setElapsed] = useState(0);
  const [running, setRunning] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [audioEnabled, setAudioEnabled] = useState(false);
  const [audioError, setAudioError] = useState('');
  const [rhythm, setRhythm] = useState(null);
  const [beatActive, setBeatActive] = useState(false);
  const audioRef = useRef(null);

  useEffect(() => {
    if (!running) return undefined;
    const timer = window.setInterval(() => {
      setElapsed((value) => {
        const next = Math.min(value + 1, TOTAL_SECONDS);
        if (next === TOTAL_SECONDS) {
          setRunning(false);
          setCompleted(true);
        }
        return next;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [running]);

  useEffect(() => () => audioRef.current?.pause(), []);

  const togglePractice = () => {
    if (completed) {
      setElapsed(0);
      setCompleted(false);
      setRunning(true);
      return;
    }
    setRunning((value) => !value);
  };

  const reset = () => {
    setRunning(false);
    setCompleted(false);
    setElapsed(0);
  };

  const toggleAudio = async () => {
    const audio = audioRef.current;
    if (!audio) return;
    setAudioError('');
    if (audioEnabled) {
      audio.pause();
      setAudioEnabled(false);
      return;
    }
    try {
      await audio.play();
      setAudioEnabled(true);
      if (!rhythm) {
        const response = await fetch('./media/breathing-rhythm.json');
        if (response.ok) setRhythm(await response.json());
      }
    } catch (error) {
      setAudioError('环境音暂时无法播放，不影响正常呼吸练习。');
    }
  };

  const handleAudioTime = () => {
    const times = rhythm?.onsets || [];
    const time = audioRef.current?.currentTime || 0;
    setBeatActive(times.some((onset) => Math.abs(onset - time) < 0.12));
  };

  const phase = elapsed % 10 < 4 ? '慢慢吸气' : '缓缓呼气';
  const cycle = Math.min(Math.floor(elapsed / 10) + 1, 3);

  return (
    <section className="breathing-card" id="breathing" aria-labelledby="breathing-title">
      <div className="section-heading section-heading--compact">
        <div>
          <span className="section-kicker">给身心一点空间</span>
          <h2 id="breathing-title">30 秒呼吸练习</h2>
        </div>
        <span className="breathing-card__cycles">共 3 组 · 4 秒吸气 / 6 秒呼气</span>
      </div>
      <div className="breathing-card__body">
        <div className={`breath-orb ${running ? 'is-running' : ''} ${beatActive ? 'is-beating' : ''}`} aria-hidden="true">
          <span>{completed ? '完成' : running ? phase : '准备好'}</span>
        </div>
        <div className="breathing-card__status" aria-live="polite">
          {completed ? (
            <>
              <SuccessAnimation />
              <h3>这一组练习完成了</h3>
              <p>保持自然呼吸。如果感到头晕或不适，请立即停止。</p>
            </>
          ) : (
            <>
              <span className="breathing-card__count">{running ? `第 ${cycle} 组` : '跟着圆圈的节奏'}</span>
              <h3>{running ? phase : '坐稳、放松肩膀，再开始'}</h3>
              <p>{running ? `还剩 ${TOTAL_SECONDS - elapsed} 秒，不必刻意深呼吸。` : '环境音默认关闭，您可以安静完成练习。'}</p>
            </>
          )}
          <div className="breathing-card__actions">
            <button className="button button--primary" type="button" onClick={togglePractice}>
              {running ? <PauseOutlined /> : <PlayCircleOutlined />}
              {running ? '暂停' : completed ? '再练一组' : elapsed > 0 ? '继续练习' : '开始练习'}
            </button>
            <button className="button button--quiet" type="button" onClick={toggleAudio} aria-pressed={audioEnabled}>
              <SoundOutlined />{audioEnabled ? '关闭环境音' : '开启环境音'}
            </button>
            {(elapsed > 0 || completed) && (
              <button className="icon-button" type="button" onClick={reset} aria-label="重置呼吸练习" title="重置练习"><StopOutlined /></button>
            )}
          </div>
          {audioError && <p className="inline-error" role="status">{audioError}</p>}
          {audioEnabled && rhythm && <span className="rhythm-note">已载入环境音节奏标记</span>}
        </div>
      </div>
      <audio
        ref={audioRef}
        src="./media/calm-ocean-breeze.mp3"
        preload="none"
        loop
        onTimeUpdate={handleAudioTime}
        onEnded={() => setAudioEnabled(false)}
      />
    </section>
  );
};

export default BreathingExercise;
