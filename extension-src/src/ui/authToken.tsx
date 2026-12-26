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
      console.warn('DSH Chrome 桥接器：pairing.json 存在，但不包含有效令牌');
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
          <h2 className='card-title'>DSH 配对</h2>
        </div>
        <div className='card-body'>
          <div className='muted'>此 Chrome 配置文件已通过 <code>pairing.json</code> 中的每机随机令牌与 DSH Chrome 桥接器配对。</div>
          <div className='muted'>本地 DSH 桥接器读取同一个文件，因此会自动连接，无需连接确认对话框，也无需选择标签页。令牌绝不会保存到 Git。</div>
        </div>
        <div className='card-footer'>
          <div className='muted'>如需重新配对此机器，请再次运行 <code>tools/install.ps1</code>，或删除 <code>pairing.json</code> 后重新加载扩展程序。请勿共享令牌。</div>
        </div>
      </div>
    );
  }

  if (!auth)
    return <div className='card'><div className='card-body'><div className='muted'>正在加载配对状态…</div></div></div>;

  return (
    <div className='card'>
      <div className='card-header'>
        <h2 className='card-title'>令牌</h2>
      </div>
      <div className='card-body'>
        <div className='muted'>拥有此令牌的客户端无需连接确认对话框即可连接。请为客户端设置以下环境变量：</div>
        <div className='auth-token-container'>
          <code className='auth-token-code'>{authTokenCode(auth.token)}</code>
          <CopyToClipboard value={authTokenCode(auth.token)} />
        </div>
      </div>
      <div className='card-footer'>
        <div className='muted'>新令牌会使当前令牌失效。已连接的客户端会保持连接，直到你将其断开。</div>
        <Button variant='default' onClick={onRegenerateToken}>轮换令牌</Button>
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
