const express = require('express');
const path = require('path');
const app = express();
const PORT = process.env.PORT || 3004;

app.use('/static', express.static(path.join(__dirname, 'static')));

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'portal' });
});

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'static', 'index.html'));
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Portal running on port ${PORT}`);
});
