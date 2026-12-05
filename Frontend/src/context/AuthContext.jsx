import { useCallback, useState } from 'react';
import { jwtDecode } from 'jwt-decode';
import { AuthContext } from './auth';

const API_TIMEOUT_MS = 10000;
const EMPTY_SESSION = {
    token: null,
    role: null,
    companyId: null,
    companyName: null,
};

const getSessionFromToken = (accessToken) => {
    const decoded = jwtDecode(accessToken);
    if (typeof decoded.exp !== 'number' || decoded.exp <= Date.now() / 1000) {
        throw new Error('Access token has expired or is missing an expiry.');
    }

    return {
        token: accessToken,
        role: decoded.role || null,
        companyId: decoded.company_id || null,
        companyName: decoded.company_name || null,
    };
};

const getStoredSession = () => {
    const storedToken = localStorage.getItem('access_token');
    if (!storedToken) return EMPTY_SESSION;

    try {
        return getSessionFromToken(storedToken);
    } catch {
        localStorage.removeItem('access_token');
        localStorage.removeItem('refresh_token');
        return EMPTY_SESSION;
    }
};

export const AuthProvider = ({ children }) => {
    const [session, setSession] = useState(getStoredSession);
    const { token, role, companyId, companyName } = session;

    const loginUser = async (username, password) => {
        try {
            const response = await fetch("http://127.0.0.1:8000/api/token/", {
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

            return { success: true };
        } catch {
            return { success: false, error: "Server is unreachable" };
        }
    };

    const logoutUser = useCallback(() => {
        localStorage.removeItem("access_token");
        localStorage.removeItem("refresh_token");
        setSession(EMPTY_SESSION);
    }, []);

    const authFetch = useCallback(async (url, options = {}) => {
        const sendRequest = (accessToken) => {
            const signal = options.signal
                ? AbortSignal.any([options.signal, AbortSignal.timeout(API_TIMEOUT_MS)])
                : AbortSignal.timeout(API_TIMEOUT_MS);
            return fetch(url, {
                ...options,
                headers: {
                    ...options.headers,
                    Authorization: `Bearer ${accessToken}`,
                },
                signal,
            });
        };

        try {
            let response = await sendRequest(token);
            if (response.status !== 401) return response;

            const refreshToken = localStorage.getItem("refresh_token");
            if (!refreshToken) {
                logoutUser();
                return response;
            }

            const refreshResponse = await fetch("http://127.0.0.1:8000/api/token/refresh/", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ refresh: refreshToken }),
                signal: AbortSignal.timeout(API_TIMEOUT_MS),
            });

            if (!refreshResponse.ok) {
                logoutUser();
                return response;
            }

            const data = await refreshResponse.json();
            if (!data.access) {
                logoutUser();
                return response;
            }

            const refreshedSession = getSessionFromToken(data.access);
            localStorage.setItem("access_token", data.access);
            if (data.refresh) {
                localStorage.setItem("refresh_token", data.refresh);
            }
            setSession(refreshedSession);

            response = await sendRequest(data.access);
            if (response.status === 401) logoutUser();
            return response;
        } catch (error) {
            logoutUser();
            throw error;
        }
    }, [logoutUser, token]);

    return (
        <AuthContext.Provider value={{ token, role, companyId, companyName, isAuthenticated: Boolean(token), loginUser, logoutUser, authFetch }}>
            {children}
        </AuthContext.Provider>
    );
};
