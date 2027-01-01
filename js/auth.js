(function () {
    const STORAGE_KEYS = {
        sessionToken: 'expenseManager_sessionToken',
        userEmail: 'expenseManager_userEmail',
        userName: 'expenseManager_userName'
    };

    // Use sessionStorage so the session does not persist across browser restarts
    const storage = sessionStorage;

    function getEl(id) {
        return document.getElementById(id);
    }

    function showApp() {
        const appRoot = getEl('app-root');
        const authGate = getEl('auth-gate');
        if (appRoot) {
            appRoot.classList.add('visible');
            appRoot.classList.remove('hidden');
        }
        if (authGate) {
            authGate.classList.add('hidden');
            authGate.classList.remove('visible');
        }
    }

    function refreshAppData() {
        if (typeof window.initializeAppAfterAuth === 'function') {
            const ready = window.initializeAppAfterAuth();
            if (!ready) {
                console.warn('[AUTH] App init deferred until token is available');
                return;
            }
        }
        if (typeof window.loadHomeData === 'function') {
            try {
                window.loadHomeData();
            } catch (err) {
                console.error('[AUTH] loadHomeData after login failed', err);
            }
        }
    }

    function hideApp() {
        const appRoot = getEl('app-root');
        const authGate = getEl('auth-gate');
        if (appRoot) {
            appRoot.classList.remove('visible');
            appRoot.classList.add('hidden');
        }
        if (authGate) {
            authGate.classList.remove('hidden');
        }
    }

    function clearSession() {
        storage.removeItem(STORAGE_KEYS.sessionToken);
        storage.removeItem(STORAGE_KEYS.userEmail);
        storage.removeItem(STORAGE_KEYS.userName);
        console.log('[AUTH] Session cleared');
    }

    function decodeJwtPayload(token) {
        const parts = token.split('.');
        if (parts.length !== 3) {
            throw new Error('Invalid JWT format');
        }
        const payload = parts[1]
            .replace(/-/g, '+')
            .replace(/_/g, '/');
        const padded = payload.padEnd(payload.length + (4 - (payload.length % 4)) % 4, '=');
        const decoded = atob(padded);
        return JSON.parse(decoded);
    }

    function initGoogleAuth() {
        if (!window.google || !google.accounts || !google.accounts.id) {
            console.warn('[AUTH] Google Identity Services not ready');
            return false;
        }

        google.accounts.id.initialize({
            client_id: '443549607958-j392cki6rankqqi597sav782hg80adon.apps.googleusercontent.com',
            callback: handleCredentialResponse
        });

        const button = getEl('gsi-button');
        if (button) {
            google.accounts.id.renderButton(button, {
                theme: 'outline',
                size: 'large',
                shape: 'pill',
                text: 'signin',
                width: 280
            });
        }

        return true;
    }

    function pollForGsiReady() {
        if (initGoogleAuth()) return;
        let attempts = 0;
        const maxAttempts = 25; // ~5s with 200ms interval
        const intervalId = setInterval(() => {
            attempts += 1;
            if (initGoogleAuth() || attempts >= maxAttempts) {
                clearInterval(intervalId);
            }
        }, 200);
    }

    function restoreSession() {
        const token = storage.getItem(STORAGE_KEYS.sessionToken);
        const email = storage.getItem(STORAGE_KEYS.userEmail);
        
        if (token && email) {
            console.log('[AUTH] Restoring session for', email);
            showApp();
            refreshAppData();
        } else {
            console.log('[AUTH] No valid session found');
            clearSession();
            hideApp();
            if (typeof window.resetAppInitialization === 'function') {
                window.resetAppInitialization();
            }
        }
    }

    function logoutUser({ revoke = true } = {}) {
        const email = storage.getItem(STORAGE_KEYS.userEmail);
        console.log('[AUTH] Logging out user:', email);
        
        clearSession();

        if (revoke && window.google?.accounts?.id && email) {
            try {
                google.accounts.id.revoke(email, () => {
                    console.log('[AUTH] Token revoked for', email);
                });
            } catch (err) {
                console.warn('[AUTH] Revoke failed', err);
            }
        }

        hideApp();
        if (typeof window.resetAppInitialization === 'function') {
            window.resetAppInitialization();
        }
    }

    function showAuthError(message) {
        const toast = document.getElementById('toast');
        if (!toast) return;
        toast.textContent = message;
        toast.className = 'toast error show';
        setTimeout(() => toast.classList.remove('show'), 4000);
    }

    // Swap the Google token (valid for about an hour) for the server's own session token
    async function startSession(credential) {
        const response = await fetch(
            `${window.EXPENSE_SUPABASE_URL}/functions/v1/${window.EXPENSE_SUPABASE_FUNCTION_NAME}`,
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'apikey': window.EXPENSE_SUPABASE_ANON_KEY || '',
                    'X-Google-Id-Token': credential
                },
                body: JSON.stringify({ action: 'startSession' })
            }
        );
        const result = await response.json();
        if (!result?.success || !result.sessionToken) {
            throw new Error(result?.message || 'Sign-in failed. Please try again.');
        }
        return result.sessionToken;
    }

    window.handleCredentialResponse = async function handleCredentialResponse(response) {
        try {
            const credential = response && response.credential;
            if (!credential) {
                console.warn('[AUTH] Missing credential');
                return;
            }
            const payload = decodeJwtPayload(credential);
            const email = payload.email || '';
            const name = payload.name || '';

            if (!email) {
                console.error('[AUTH] No email in token');
                return;
            }

            const sessionToken = await startSession(credential);
            storage.setItem(STORAGE_KEYS.sessionToken, sessionToken);
            storage.setItem(STORAGE_KEYS.userEmail, email);
            storage.setItem(STORAGE_KEYS.userName, name);

            console.log('[AUTH] Signed in as', email);
            showApp();
            refreshAppData();
        } catch (error) {
            console.error('[AUTH] Failed to handle credential', error);
            showAuthError(error?.message || 'Sign-in failed. Please try again.');
        }
    };

    document.addEventListener('DOMContentLoaded', () => {
        // Ensure initial gate state is consistent before any auth checks
        hideApp();
        restoreSession();
        pollForGsiReady();
    });

    // Centralized unauthorized handler
    function handleUnauthorized(message) {
        console.warn('[AUTH] Unauthorized access detected');
        showAuthError(message || 'Please sign in again.');
        logoutUser({ revoke: false });
    }

    // Expose shared auth storage so other modules use the same keys
    window.AUTH_STORAGE_KEYS = STORAGE_KEYS;
    window.AUTH_STORAGE = storage;

    // Expose minimal auth hooks for the app shell
    window.appAuth = {
        logout: logoutUser,
        showApp,
        hideApp,
        handleUnauthorized,
        getUserEmail: () => storage.getItem(STORAGE_KEYS.userEmail),
        getUserName: () => storage.getItem(STORAGE_KEYS.userName),
        isSignedIn: () => !!(storage.getItem(STORAGE_KEYS.sessionToken) && storage.getItem(STORAGE_KEYS.userEmail))
    };
})();
