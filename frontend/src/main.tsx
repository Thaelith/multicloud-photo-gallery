import { InteractionRequiredAuthError, PublicClientApplication } from '@azure/msal-browser';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/geist';
import './style.css';
import { createApi } from './api';
import { App } from './App';
import { startAnalytics } from './analytics';

const frontendId = import.meta.env.VITE_ENTRA_FRONTEND_ID || '04d4d8a6-c072-478a-b388-ac7292358be9';
const apiId = import.meta.env.VITE_ENTRA_API_ID || 'a66c202e-5f4f-4ad2-8704-6a61f13a588e';
const redirectUri = window.location.origin + '/redirect.html';
const scopes = ['api://' + apiId + '/access_as_user'];
const auth = new PublicClientApplication({
  auth: {
    clientId: frontendId,
    authority: 'https://login.microsoftonline.com/common',
    redirectUri,
    postLogoutRedirectUri: window.location.origin,
  },
  cache: { cacheLocation: 'sessionStorage' },
});

const root = createRoot(document.getElementById('root')!);
async function signIn() {
  const { account } = await auth.loginPopup({ scopes, prompt: 'select_account' });
  auth.setActiveAccount(account);
  window.location.reload();
}

async function start() {
  await auth.initialize();
  const account = auth.getActiveAccount() ?? auth.getAllAccounts()[0];
  if (account) auth.setActiveAccount(account);
  const api =
    account &&
    createApi(async () => {
      try {
        return (await auth.acquireTokenSilent({ account, scopes })).accessToken;
      } catch (error) {
        if (error instanceof InteractionRequiredAuthError) {
          throw new Error('Your Microsoft session needs attention. Sign out, then sign in again.');
        }
        throw new Error('Could not connect to Microsoft. Try again.');
      }
    });
  startAnalytics();
  root.render(<App api={api} signIn={signIn} signOut={() => auth.logoutRedirect({ account })} />);
}

root.render(<App loading signIn={signIn} />);
start().catch(() => {
  root.render(
    <App
      signIn={signIn}
      initialError="Microsoft sign-in could not finish. Try signing in again."
    />,
  );
});
