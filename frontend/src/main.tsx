import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css';
import './styles/tokens.css';
import './styles/base.css';
import './styles/components.css';
import './styles/layout.css';
import './styles/patterns.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router';
import { DialogProvider } from './app/dialog';
import { router } from './app/router';
import { SessionProvider } from './app/session';
import { ThemeProvider } from './app/theme';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider>
      <SessionProvider>
        <DialogProvider>
          <RouterProvider router={router} />
        </DialogProvider>
      </SessionProvider>
    </ThemeProvider>
  </StrictMode>,
);
