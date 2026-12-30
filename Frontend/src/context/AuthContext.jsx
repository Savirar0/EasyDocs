import { useCallback, useEffect, useRef, useState } from 'react';
import { jwtDecode } from 'jwt-decode';
import { AuthContext } from './auth';

const API_TIMEOUT_MS = 10000;
const TOKEN_REFRESH_BUFFER_MS = 60 * 1000;
const TOKEN_REFRESH_RETRY_MS = 30 * 1000;
const API_ORIGIN = "http://127.0.0.1:8000";
const EMPTY_SESSION = {
    token: null,
    role: null,
    teamId: null,
    teamName: null,
};

const getSessionFromToken = (accessToken) => {
    const decoded = jwtDecode(accessToken);
    if (typeof decoded.exp !== 'number' || decoded.exp <= Date.now() / 1000) {
        throw new Error('Access token has expired or is missing an expiry.');
    }

    return {
        token: accessToken,
        role: decoded.role || null,
        teamId: decoded.team_id || null,
        teamName: decoded.team_name || null,
    };
};

const getStoredSession = () => {
    const storedToken = localStorage.getItem('access_token');
    if (!storedToken) return EMPTY_SESSION;

    try {
        return getSessionFromToken(storedToken);
    } catch {
        localStorage.removeItem('access_token');
        return EMPTY_SESSION;
    }
};

export const AuthProvider = ({ children }) => {
    const [session, setSession] = useState(getStoredSession);
    const [isAuthReady, setIsAuthReady] = useState(false);
    const refreshInFlightRef = useRef(null);
    const { token, role, teamId, teamName } = session;

    const logoutUser = useCallback(() => {
        localStorage.removeItem("access_token");
        localStorage.removeItem("refresh_token");
        setSession(EMPTY_SESSION);
        setIsAuthReady(true);
    }, []);

    const refreshSession = useCallback(() => {
        if (refreshInFlightRef.current) return refreshInFlightRef.current;

        const refreshToken = localStorage.getItem("refresh_token");
        if (!refreshToken) {
            logoutUser();
            return Promise.resolve(null);
        }

        const refreshPromise = (async () => {
            const response = await fetch(`${API_ORIGIN}/api/token/refresh/`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ refresh: refreshToken }),
                signal: AbortSignal.timeout(API_TIMEOUT_MS),
            });

            if (!response.ok) {
                if (response.status >= 500 || response.status === 429) {
                    throw new Error(`Token refresh failed (${response.status}).`);
                }
                logoutUser();
                return null;
            }

            const data = await response.json();
            if (typeof data.access !== "string") {
                logoutUser();
                return null;
            }

            let refreshedSession;
            try {
                refreshedSession = getSessionFromToken(data.access);
            } catch {
                logoutUser();
                return null;
            }

            localStorage.setItem("access_token", data.access);
            if (data.refresh) {
                localStorage.setItem("refresh_token", data.refresh);
            }
            setSession(refreshedSession);
            return refreshedSession;
        })();

        refreshInFlightRef.current = refreshPromise;
        return refreshPromise.finally(() => {
            if (refreshInFlightRef.current === refreshPromise) {
                refreshInFlightRef.current = null;
            }
        });
    }, [logoutUser]);

    useEffect(() => {
        let active = true;
        const restoreSession = async () => {
            const storedToken = localStorage.getItem("access_token");
            if (!storedToken) {
                if (localStorage.getItem("refresh_token")) {
                    try {
                        await refreshSession();
                    } catch {
                        // A transient network failure should not destroy a valid refresh token.
                    }
                }
                if (active) setIsAuthReady(true);
                return;
            }

            try {
                const restoredSession = getSessionFromToken(storedToken);
                if (active) setSession(restoredSession);
            } catch {
                localStorage.removeItem("access_token");
                if (localStorage.getItem("refresh_token")) {
                    try {
                        await refreshSession();
                    } catch {
                        // Keep the refresh token so a later request can retry.
                    }
                } else {
                    logoutUser();
                }
            } finally {
                if (active) setIsAuthReady(true);
            }
        };

        restoreSession();
        return () => {
            active = false;
        };
    }, [logoutUser, refreshSession]);

    useEffect(() => {
        if (
            token ||
            !isAuthReady ||
            !localStorage.getItem("refresh_token")
        ) {
            return undefined;
        }

        let active = true;
        let timer;
        const retryRestore = async () => {
            try {
                await refreshSession();
            } catch {
                if (active && localStorage.getItem("refresh_token")) {
                    timer = window.setTimeout(retryRestore, TOKEN_REFRESH_RETRY_MS);
                }
            }
        };
        timer = window.setTimeout(retryRestore, TOKEN_REFRESH_RETRY_MS);

        return () => {
            active = false;
            window.clearTimeout(timer);
        };
    }, [isAuthReady, refreshSession, token]);

    useEffect(() => {
        if (!token) return undefined;

        let active = true;
        let timer;
        const scheduleRefresh = () => {
            let refreshDelay;
            try {
                const expiresAt = jwtDecode(token).exp * 1000;
                refreshDelay = Math.max(
                    0,
                    expiresAt - Date.now() - TOKEN_REFRESH_BUFFER_MS
                );
            } catch {
                logoutUser();
                return;
            }

            timer = window.setTimeout(async () => {
                try {
                    const refreshedSession = await refreshSession();
                    if (!refreshedSession) return;
                    if (active) setIsAuthReady(true);
                } catch {
                    if (active) scheduleRetry();
                }
            }, refreshDelay);
        };

        const scheduleRetry = () => {
            timer = window.setTimeout(async () => {
                try {
                    const refreshedSession = await refreshSession();
                    if (refreshedSession && active) setIsAuthReady(true);
                } catch {
                    if (active) scheduleRetry();
                }
            }, TOKEN_REFRESH_RETRY_MS);
        };

        scheduleRefresh();
        return () => {
            active = false;
            window.clearTimeout(timer);
        };
    }, [logoutUser, refreshSession, token]);

    useEffect(() => {
        const syncSession = (event) => {
            if (event.key === "access_token" && event.newValue) {
                try {
                    setSession(getSessionFromToken(event.newValue));
                    setIsAuthReady(true);
                } catch {
                    logoutUser();
                }
            } else if (
                (event.key === "access_token" || event.key === "refresh_token") &&
                event.newValue === null
            ) {
                setSession(EMPTY_SESSION);
                setIsAuthReady(true);
            }
        };
        window.addEventListener("storage", syncSession);
        return () => window.removeEventListener("storage", syncSession);
    }, [logoutUser]);

    const loginUser = async (username, password) => {
        try {
            const response = await fetch(`${API_ORIGIN}/api/token/`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ username, password }),
            });

            if (!response.ok) {
                return { success: false, error: "Invalid username or password" };
            }

            const data = await response.json();
            const newSession = getSessionFromToken(data.access);

            localStorage.setItem("access_token", data.access);
            localStorage.setItem("refresh_token", data.refresh);
            setSession(newSession);
            setIsAuthReady(true);

            return { success: true };
        } catch {
            return { success: false, error: "Server is unreachable" };
        }
    };

    const authFetch = useCallback(async (url, options = {}) => {
        const sendRequest = (accessToken) => {
            const signal = options.signal
                ? AbortSignal.any([options.signal, AbortSignal.timeout(API_TIMEOUT_MS)])
                : AbortSignal.timeout(API_TIMEOUT_MS);
            return fetch(url, {
                ...options,
                headers: {
                    ...options.headers,
                    Authorization: `Bearer ${accessToken || ""}`,
                },
                signal,
            });
        };

        try {
            let response = await sendRequest(
                localStorage.getItem("access_token") || token
            );
            if (response.status !== 401) return response;

            const refreshedSession = await refreshSession();
            if (!refreshedSession) return response;
            response = await sendRequest(refreshedSession.token);
            if (response.status === 401) logoutUser();
            return response;
        } catch {
            throw new Error("The request could not reach the server. Your session is still active.");
        }
    }, [logoutUser, refreshSession, token]);

    return (
        <AuthContext.Provider value={{ token, role, teamId, teamName, isAuthenticated: Boolean(token), isAuthReady, loginUser, logoutUser, authFetch }}>
            {children}
        </AuthContext.Provider>
    );
};
