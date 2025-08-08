const express = require('express');
const router = express.Router();
const Project = require('../models/Project');
const jwt = require('jsonwebtoken');

const adminAuth = (req, res, next) => {
  const auth = req.headers.authorization;
  if (!auth) return res.status(401).json({ error: 'Missing token' });
  const token = auth.replace('Bearer ', '');
  try {
    const payload = jwt.verify(token, process.env.JWT_ADMIN_SECRET);
    if (payload && payload.role === 'admin') return next();
    return res.status(403).json({ error: 'Forbidden' });
  } catch (err) {
    return res.status(401).json({ error: 'Invalid token' });
  }
};

// Create project
router.post('/projects', adminAuth, async (req, res) => {
  try {
    const { projectId, name, status } = req.body;
    const p = new Project({ projectId, name, status });
    await p.save();
    res.json(p);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Update project and notify users (note: index.js will expose a notifier function)
router.put('/projects/:projectId', adminAuth, async (req, res) => {
  try {
    const { projectId } = req.params;
    const { name, status } = req.body;
    const project = await Project.findOne({ projectId });
    if (!project) return res.status(404).json({ error: 'Project not found' });
    if (name) project.name = name;
    if (status) project.status = status;
    project.updatedAt = new Date();
    await project.save();

    // Notify via global notifier if present
    if (req.app && req.app.locals && typeof req.app.locals.notifyProjectUpdate === 'function') {
      req.app.locals.notifyProjectUpdate(project);
    }

    res.json(project);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;