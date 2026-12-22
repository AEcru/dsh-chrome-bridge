/**
 * Copyright (c) Microsoft Corporation.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 * http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 *
 * Modified by the DSH Chrome Bridge project: a per-machine pairing.json token
 * is preferred over the extension-local random token so a local DSH bridge can
 * pair without a manually copied token or a connection confirmation click.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { CopyToClipboard } from './copyToClipboard';
import { Button } from './tabItem';
import './authToken.css';

export type AuthTokenInfo = {
  token: string;
  source: 'dsh-pairing' | 'local';
};

const PAIRING_TOKEN_PATTERN = /^[A-Za-z0-9_-]{32,}$/;

async function getPairingToken(): Promise<string | undefined> {
  try {
    const response = await fetch(chrome.runtime.getURL('pairing.json'), { cache: 'no-store' });
    if (!response.ok)
      return undefined;
    const data = await response.json() as { token?: unknown };
    if (typeof data.token === 'string' && PAIRING_TOKEN_PATTERN.test(data.token))
      return data.token;
    console.warn('DSH Chrome Bridge: pairing.json is present but does not contain a valid token');
  } catch {
    // An unpacked build without pairing.json falls back to the upstream behavior.
  }
  return undefined;
}

/**
 * Resolve the token used to authenticate local Playwright MCP/CLI clients.
 * pairing.json is written by tools/install.ps1 and read by tools/mcp-entry.mjs.
 */
export const getAuthToken = async (): Promise<AuthTokenInfo> => {
  const pairingToken = await getPairingToken();
  if (pairingToken)
    return { token: pairingToken, source: 'dsh-pairing' };
  return { token: getOrCreateAuthToken(), source: 'local' };
};

export const AuthTokenSection: React.FC<{}> = ({}) => {
  const [auth, setAuth] = useState<AuthTokenInfo | null>(null);

  useEffect(() => {
    let alive = true;
    void getAuthToken().then(value => {
      if (alive)
        setAuth(value);
    });
    return () => { alive = false; };
  }, []);

  const onRegenerateToken = useCallback(() => {
    const newToken = generateAuthToken();
    localStorage.setItem('auth-token', newToken);
    setAuth({ token: newToken, source: 'local' });
  }, []);

  if (auth?.source === 'dsh-pairing') {
    return (
      <div className='card'>
        <div className='card-header'>
          <h2 className='card-title'>DSH pairing</h2>
        </div>
        <div className='card-body'>
          <div className='muted'>This Chrome profile is paired with DSH Chrome Bridge through a per-machine random token in <code>pairing.json</code>.</div>
          <div className='muted'>The local DSH bridge reads the same file, so it connects automatically with no connection dialog or tab selection. The token is never stored in Git.</div>
        </div>
        <div className='card-footer'>
          <div className='muted'>To re-pair this machine, run <code>tools/install.ps1</code> again or delete <code>pairing.json</code> and reload the extension. Do not share the token.</div>
        </div>
      </div>
    );
  }

  if (!auth)
    return <div className='card'><div className='card-body'><div className='muted'>Loading pairing status…</div></div></div>;

  return (
    <div className='card'>
      <div className='card-header'>
        <h2 className='card-title'>Token</h2>
      </div>
      <div className='card-body'>
        <div className='muted'>A client that has this token connects without the connection dialog. Set this environment variable for the client:</div>
        <div className='auth-token-container'>
          <code className='auth-token-code'>{authTokenCode(auth.token)}</code>
          <CopyToClipboard value={authTokenCode(auth.token)} />
        </div>
      </div>
      <div className='card-footer'>
        <div className='muted'>A new token makes this one invalid. Connected clients stay connected until you disconnect them.</div>
        <Button variant='default' onClick={onRegenerateToken}>Rotate token</Button>
      </div>
    </div>
  );
};

function authTokenCode(authToken: string) {
  return `PLAYWRIGHT_MCP_EXTENSION_TOKEN=${authToken}`;
}

function generateAuthToken(): string {
  // Generate a cryptographically secure random token
  const array = new Uint8Array(32);
  crypto.getRandomValues(array);
  // Convert to base64 and make it URL-safe
  return btoa(String.fromCharCode.apply(null, Array.from(array)))
      .replace(/[+/=]/g, match => {
        switch (match) {
          case '+': return '-';
          case '/': return '_';
          case '=': return '';
          default: return match;
        }
      });
}

export const getOrCreateAuthToken = (): string => {
  let token = localStorage.getItem('auth-token');
  if (!token) {
    token = generateAuthToken();
    localStorage.setItem('auth-token', token);
  }
  return token;
};
