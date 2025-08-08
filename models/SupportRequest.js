const mongoose = require('mongoose');

const SupportRequestSchema = new mongoose.Schema({
  telegramId: { type: Number, required: true },
  projectId: { type: String },
  message: { type: String, required: true },
  status: { type: String, default: 'pending' },
  createdAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model('SupportRequest', SupportRequestSchema);