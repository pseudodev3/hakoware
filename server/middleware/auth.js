const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { markUserActive } = require('../services/chatPresence');

module.exports = async function auth(req, res, next) {
  const token = req.header('x-auth-token');

  if (!token) {
    return res.status(401).json({ msg: 'No token, authorization denied' });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
    const userId = decoded?.user?.id;
    if (!userId) return res.status(401).json({ msg: 'Token is not valid' });

    const user = await User.findById(userId).select('_id authVersion +suspendedAt');
    if (!user) return res.status(401).json({ msg: 'Token is not valid' });
    if (user.suspendedAt) {
      return res.status(403).json({ msg: 'This account has been suspended.' });
    }

    const tokenVersion = Number(decoded.user.v) || 0;
    const currentVersion = Number(user.authVersion) || 0;
    if (tokenVersion !== currentVersion) {
      return res.status(401).json({ msg: 'Session has expired. Sign in again.' });
    }

    req.user = { id: String(user._id) };
    markUserActive(req.user.id);
    return next();
  } catch {
    return res.status(401).json({ msg: 'Token is not valid' });
  }
};
