import './tenant.js'; // must load first: patches fetch/EventSource with the current business
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import UpdateBar from './components/UpdateBar.jsx';
import InviteAcceptPage from './pages/InviteAcceptPage.jsx';
import './index.css';

import { APP_ZOOM } from './constants.js';
document.documentElement.style.setProperty('--app-zoom', String(APP_ZOOM));

// Invitation links (#/invite/<token>) open without signing in, before the app's router runs.
const invite = window.location.hash.match(/^#\/invite\/([A-Za-z0-9_-]+)/);
const root = invite
  ? <InviteAcceptPage token={invite[1]} onDone={() => { window.location.hash = ''; window.location.reload(); }} />
  : <App />;

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    {root}
    <UpdateBar />
  </React.StrictMode>
);
