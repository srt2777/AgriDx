import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import { installResizeFallback } from './lib/resize-fallback';
import { installMotionTokens } from './lib/motion-tokens';
import { applyPremiumMotionFlag } from './components/motion/flag';
import App from './app';
installMotionTokens();
if (typeof document !== 'undefined') {
  applyPremiumMotionFlag(document.documentElement);
  // Portals, including toasts, inherit the same appearance as the workspace.
  document.documentElement.dataset.uiVersion = 'new';
}
import './index.css';
import './tailwind-theme.css';
import './typography.css';
import './liquid-glass.css';
import './motion.css';
import './components/motion/premium-motion.css';
import './new-version-polish.css';
import './new-version-tokens.css';
import './wheat-motif.css';
import './premium-workspace.css';
import './material-you.css';
import './new-version-unify.css';
import './new-version-mechanical.css';
import './ui/workbench.css';
import './spring-glass.css';
import './styles/modern-field.css';
import './new-version-mobile-harmony.css';
import './styles/surface.css';
import './styles/platform.css';
import './pages/ChatPage/chat-layout.css';

// 使用 HashRouter：路由挂在 URL 的 # 之后（如 /#/chat），
// 服务器始终只收到路径 /，静态托管无需 SPA 重写即可直接打开或刷新对话页。
// 代价是 URL 带 #；如需干净的 /chat 路径，需在托管层另行配置重定向/回退。

installResizeFallback(window, document.documentElement);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <HashRouter>
      <App />
    </HashRouter>
  </StrictMode>,
);
