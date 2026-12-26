import { Match } from '../models/Match.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { notFound } from '../utils/httpError.js';

/** Resolves :id to a match document (req.match) or responds 404. */
export const loadMatch = asyncHandler(async (req, _res, next) => {
  const match = await Match.findById(req.params.id).lean();
  if (!match) throw notFound(`Match "${req.params.id}" not found`);
  req.match = match;
  next();
});
