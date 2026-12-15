const express = require('express');
const rateLimit = require('express-rate-limit');
const { auth } = require('../middleware/auth');
const speechController = require('../controllers/speechController');

const router = express.Router();
const speechLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: true,
  message: {
    success: false,
    message: '语音请求较频繁，请稍后再试',
    error_code: 'SPEECH_RATE_LIMITED'
  }
});

router.use(auth);
router.get('/capabilities', speechController.capabilities);
router.post(
  '/recognize',
  speechLimiter,
  express.raw({ type: ['audio/wav', 'audio/x-wav'], limit: '3mb' }),
  speechController.recognize
);
router.post('/synthesize', speechLimiter, speechController.synthesize);

module.exports = router;
