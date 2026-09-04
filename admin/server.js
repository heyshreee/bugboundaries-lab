const express = require('express');
const path = require('path');
const app = express();
const PORT = process.env.PORT || 3006;

app.use('/static', express.static(path.join(__dirname, 'static'), {
  maxAge: 0,
  etag: false,
}));

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'static', 'index.html'));
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'static', 'index.html'));
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Admin console running on port ${PORT}`);
});
