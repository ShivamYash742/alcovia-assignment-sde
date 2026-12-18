import { createApp } from './src/http.js';

const port = Number(process.env.PORT ?? 3000);
const server = createApp();
server.listen(port, '127.0.0.1', () => {
  console.log(`Alcovia tools listening at http://127.0.0.1:${server.address().port}`);
});
