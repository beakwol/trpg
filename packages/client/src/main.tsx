import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import i18n from './i18n';
import './styles.css';

document.title = i18n.t('app.title');

// StrictMode 의도적 미사용: 개발 모드 이중 마운트가 WebSocket 룸 접속을 중복 생성함
ReactDOM.createRoot(document.getElementById('root')!).render(
  <BrowserRouter>
    <App />
  </BrowserRouter>,
);
