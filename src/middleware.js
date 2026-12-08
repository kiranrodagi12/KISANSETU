function requireAuth(req, res, next) {
  if (!req.session.user) return res.status(401).json({ success: false, error: 'Authentication required.' });
  next();
}
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.session.user) return res.status(401).json({ success: false, error: 'Authentication required.' });
    if (!roles.includes(req.session.user.role)) return res.status(403).json({ success: false, error: 'Insufficient permissions.' });
    next();
  };
}
function sameOriginForMutations(req, res, next) {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
  const origin = req.get('origin');
  if (!origin) return next(); // Non-browser clients may omit Origin; session cookie remains SameSite=Lax.
  try {
    const parsed = new URL(origin);
    if (parsed.host !== req.get('host')) return res.status(403).json({ success: false, error: 'Cross-origin request blocked.' });
  } catch {
    return res.status(403).json({ success: false, error: 'Invalid request origin.' });
  }
  next();
}
module.exports = { requireAuth, requireRole, sameOriginForMutations };
