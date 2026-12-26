import { askMatch } from '../services/ask.js';
import { badRequest } from '../utils/httpError.js';

export async function ask(req, res) {
  const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
  if (!question) throw badRequest('question is required');
  if (question.length > 200) throw badRequest('question must be 200 characters or fewer');

  const result = await askMatch(req.match._id, question);
  res.json(result);
}
