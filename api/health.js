import { getModel } from '../lib/shared.js';

export default function handler(req, res) {
  res.status(200).json({
    ok: true,
    model: getModel(),
    needsAccessCode: Boolean(process.env.ACCESS_CODE),
    hasKey: Boolean(process.env.ANTHROPIC_API_KEY),
  });
}
