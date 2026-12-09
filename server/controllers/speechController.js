const { synthesizeSpeech } = require('../services/neuralSpeechService');

exports.synthesize = async (req, res) => {
  try {
    const { audio, cached, voice } = await synthesizeSpeech(req.body?.text);
    res.set({
      'Content-Type': 'audio/mpeg',
      'Content-Length': audio.length,
      'Cache-Control': 'private, max-age=3600',
      'X-Speech-Provider': 'edge-neural',
      'X-Speech-Voice': voice,
      'X-Speech-Cache': cached ? 'hit' : 'miss'
    });
    return res.status(200).send(audio);
  } catch (error) {
    if (!error.status || error.status >= 500) {
      console.warn('神经网络语音合成失败:', error.message);
    }
    return res.status(error.status || 502).json({
      success: false,
      message: error.status ? error.message : '自然语音暂时不可用，请使用系统语音',
      error_code: error.status ? 'INVALID_SPEECH_TEXT' : 'NEURAL_TTS_UNAVAILABLE'
    });
  }
};
