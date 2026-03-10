import express from 'express';
import { handleRpcRequest } from './rpc-handler';

const app = express();
const PORT = 3000;

app.use(express.json());

app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (err instanceof SyntaxError && 'body' in err) {
    res.status(400).json({
      jsonrpc: '2.0',
      id: null,
      error: {
        code: -32600,
        message: 'Invalid request'
      }
    });
    return;
  }
  next(err);
});

app.post('/', async (req, res) => {
  try {
    const response = await handleRpcRequest(req.body);
    res.json(response);
  } catch (error) {
    console.error('Server error:', error);
    res.json({
      jsonrpc: '2.0',
      id: req.body?.id || null,
      error: {
        code: -32600,
        message: 'Invalid request'
      }
    });
  }
});

app.listen(PORT, () => {
  console.log(`Mini Solana Validator listening on port ${PORT}`);
});
