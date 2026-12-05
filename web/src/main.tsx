import { toast } from 'sonner';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

import { QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';

const client = new QueryClient({ queryCache: new QueryCache({onError: error => toast.error(error.message, {id:error.message})}), defaultOptions: { queries: { retry: false, networkMode: 'always' } } });
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={client}><App /></QueryClientProvider>
);
