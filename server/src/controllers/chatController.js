import { ChatMessage } from '../models/ChatMessage.js';
import { moderateText } from '../services/moderation.js';
import { hub } from '../utils/hub.js';
import { HttpError, badRequest } from '../utils/httpError.js';

const toDto = (m) => ({ id: m._id.toString(), matchId: m.matchId, userId: m.user.toString(), userName: m.userName, text: m.text, createdAt: m.createdAt });

export async function postMessage(req, res) {
  const text = typeof req.body?.text === 'string' ? req.body.text.replace(/\s+/g, ' ').trim() : '';
  if (!text) throw badRequest('Message text is required');
  if (text.length > 300) throw badRequest('Message must be 300 characters or fewer');

  const verdict = await moderateText(text);
  if (verdict.abusive) {
    throw new HttpError(422, 'Message blocked: it looks abusive. Please keep the chat friendly.', { moderation: { reason: verdict.reason, source: verdict.source } });
  }

  const doc = await ChatMessage.create({ matchId: req.match._id, user: req.user._id, userName: req.user.name, text });
  const message = toDto(doc);
  hub.emit('chat', { matchId: req.match._id, message });
  res.status(201).json({ message });
}

export async function listMessages(req, res) {
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 50));
  const rows = await ChatMessage.find({ matchId: req.match._id }).sort({ createdAt: -1 }).limit(limit).lean();
  res.json({ messages: rows.reverse().map(toDto) });
}
