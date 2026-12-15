import { useCallback, useEffect, useRef, useState } from 'react';
import { message } from 'antd';
import request from '../../api/request';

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

const useSpeechAssistant = ({ inputValue, setInputValue }) => {
  const [isListening, setIsListening] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [speakingId, setSpeakingId] = useState(null);
  const [speechProvider, setSpeechProvider] = useState(null);
  const [autoSpeak, setAutoSpeak] = useState(false);
  const recognitionRef = useRef(null);
  const baseInputRef = useRef('');
  const speechTaskRef = useRef(0);
  const audioRef = useRef(null);
  const audioUrlRef = useRef(null);
  const neuralWarningShownRef = useRef(false);
  const systemSpeechSupported = typeof window !== 'undefined'
    && Boolean(window.speechSynthesis)
    && typeof window.SpeechSynthesisUtterance === 'function';
  const audioSupported = typeof window !== 'undefined' && typeof window.Audio === 'function';
  const speechSupported = audioSupported || systemSpeechSupported;
  const recognitionSupported = Boolean(getRecognitionConstructor());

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
  }, []);

  const stopSpeaking = useCallback(() => {
    speechTaskRef.current += 1;
    clearAudio();
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
    setSpeakingId(null);
    setSpeechProvider(null);
  }, [clearAudio]);

  const stopListening = useCallback(() => {
    const recognition = recognitionRef.current;
    if (recognition) recognition.stop();
  }, []);

  const startListening = useCallback(() => {
    const Recognition = getRecognitionConstructor();
    if (!Recognition) {
      message.warning('当前浏览器不支持语音输入，请使用最新版 Edge 或 Chrome，或直接输入文字。');
      return;
    }
    if (recognitionRef.current) return;

    stopSpeaking();
    const recognition = new Recognition();
    baseInputRef.current = inputValue.trim();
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
      setInterimText('');
    };

    try {
      recognitionRef.current = recognition;
      recognition.start();
      setIsListening(true);
      setInterimText('');
    } catch (error) {
      recognitionRef.current = null;
      setIsListening(false);
      message.warning('麦克风暂时无法启动，请稍后重试。');
    }
  }, [inputValue, setInputValue, stopSpeaking]);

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

    try {
      const response = await request.post('/api/speech/synthesize',
        { text: speechText },
        { responseType: 'blob', timeout: 40000 });
      if (speechTaskRef.current !== taskId) return;

      const blob = response.data instanceof Blob
        ? response.data
        : new Blob([response.data], { type: 'audio/mpeg' });
      const audioUrl = window.URL.createObjectURL(blob);
      audioUrlRef.current = audioUrl;
      const audio = new window.Audio(audioUrl);
      audioRef.current = audio;
      audio.onended = () => {
        if (speechTaskRef.current !== taskId) return;
        clearAudio();
        setSpeakingId(null);
        setSpeechProvider(null);
      };
      audio.onerror = fallbackToSystem;
      await audio.play();
    } catch (error) {
      fallbackToSystem();
    }
  }, [audioSupported, clearAudio, speakWithSystem, speechSupported, stopSpeaking]);

  const changeAutoSpeak = useCallback((enabled) => {
    setAutoSpeak(enabled);
    if (!enabled) stopSpeaking();
  }, [stopSpeaking]);

  useEffect(() => () => {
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
  }, [clearAudio]);

  return {
    isListening,
    interimText,
    recognitionSupported,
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
