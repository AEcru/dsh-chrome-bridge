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
 */


import React, { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Button, ListItem, PageHeader, TabItem } from './tabItem';
import { getAuthToken } from './authToken';
import * as icons from './icons';

import type { CandidateGroup, Candidates, PageMessage, Selection, SessionOptions } from '../types';

type Status =
  | { type: 'connecting' | 'connected' | 'error', message: string }
  | { type: 'error', versionMismatch: { extensionVersion: string } };

// Version 2 clients send chrome.* commands. Version 3 clients send CDP.
const SUPPORTED_PROTOCOL_VERSIONS = [2, 3];
const params = new URLSearchParams(window.location.search);
const options = sessionOptions();

function sessionOptions(): SessionOptions {
  let clientName = '未知客户端';
  try {
    clientName = JSON.parse(params.get('client') || '{}').name || clientName;
  } catch {
  }
  const tabGroup = params.get('tabGroup') === 'false' ? undefined : {
    title: params.get('tabGroupTitle') ?? undefined,
    color: params.get('tabGroupColor') ?? undefined,
  };
  return {
    protocolVersion: requestedProtocolVersion(),
    clientName,
    tabGroup,
    background: params.get('background') === 'true',
    closeTabsOnDisconnect: params.get('closeTabsOnDisconnect') === 'true',
  };
}

function relayUrlError(relayUrl: string | null): string | undefined {
  if (!relayUrl)
    return 'URL 中缺少 mcpRelayUrl 参数。';
  try {
    const host = new URL(relayUrl).hostname;
    if (host !== '127.0.0.1' && host !== '[::1]')
      return `Playwright 扩展仅允许回环地址连接（127.0.0.1 或 [::1]）。收到的主机地址：${host}`;
  } catch (e) {
    return `URL 中的 mcpRelayUrl 参数无效：${relayUrl}。${e}`;
  }
}

function requestedProtocolVersion(): number {
  const version = parseInt(params.get('protocolVersion') ?? '', 10);
  return isNaN(version) ? 1 : version;
}

function protocolVersionError(): Status | undefined {
  if (options.protocolVersion > Math.max(...SUPPORTED_PROTOCOL_VERSIONS))
    return { type: 'error', versionMismatch: { extensionVersion: chrome.runtime.getManifest().version } };
  if (options.protocolVersion < Math.min(...SUPPORTED_PROTOCOL_VERSIONS))
    return { type: 'error', message: '客户端使用的协议版本不受支持。请将 Playwright MCP 或 CLI 更新到最新版本。' };
}

const ConnectApp: React.FC = () => {
  const [status, setStatus] = useState<Status | null>(null);
  const [candidates, setCandidates] = useState<Candidates | null>(null);
  const [selection, setSelection] = useState<Selection>({});

  const connect = useCallback(async (selection: Selection) => {
    setCandidates(null);
    const response = await chrome.runtime.sendMessage<PageMessage>({ type: 'connect', options, selection }).catch(e => ({ error: String(e) }));
    if (response?.success)
      setStatus({ type: 'connected', message: `“${options.clientName}”已连接。` });
    else
      setStatus({ type: 'error', message: response?.error || `“${options.clientName}”连接失败。` });
  }, []);

  useEffect(() => {
    const start = async () => {
      const relayUrl = params.get('mcpRelayUrl');
      const urlError = relayUrlError(relayUrl);
      if (urlError) {
        setStatus({ type: 'error', message: urlError });
        return;
      }
      const versionError = protocolVersionError();
      if (versionError) {
        setStatus(versionError);
        return;
      }
      setStatus({ type: 'connecting', message: `“${options.clientName}”正在尝试连接到 Playwright 扩展。` });
      await chrome.runtime.sendMessage<PageMessage>({ type: 'connectionRequested', mcpRelayUrl: relayUrl! });

      const token = params.get('token');
      if (!token) {
        setCandidates(await chrome.runtime.sendMessage<PageMessage>({ type: 'getCandidates' }));
        return;
      }
      // This page can become the blank tab of the client; keep the token out of its history.
      const url = new URL(window.location.href);
      url.searchParams.delete('token');
      window.history.replaceState(null, '', url);
      const auth = await getAuthToken();
      if (token !== auth.token) {
        setStatus({
          type: 'error',
          message: auth.source === 'dsh-pairing'
            ? 'DSH 配对令牌不匹配。请重新运行 tools/install.ps1，或重新加载未打包的扩展程序。'
            : '提供的令牌无效。',
        });
        return;
      }
      let selection: Selection = {};
      const title = options.tabGroup?.title;
      if (params.get('resumeSession') === 'true' && title) {
        const { groups }: Candidates = await chrome.runtime.sendMessage<PageMessage>({ type: 'getCandidates' });
        const matches = groups.filter(group => group.color === 'grey' && group.title === title);
        if (matches.length === 1)
          selection = { groupId: matches[0].id };
      }
      await connect(selection);
    };
    void start();
    // The service worker holds the pending request and stops after 30s without messages.
    const keepalive = setInterval(() => void chrome.runtime.sendMessage<PageMessage>({ type: 'keepalive' }).catch(() => {}), 20_000);
    return () => clearInterval(keepalive);
  }, [connect]);

  const toggleGroup = (groupId: number) => setSelection(selection.groupId === groupId ? {} : { groupId });
  const toggleTab = (tabId: number) => {
    const tabIds = selection.tabIds ?? [];
    setSelection({ tabIds: tabIds.includes(tabId) ? tabIds.filter(id => id !== tabId) : [...tabIds, tabId] });
  };

  return (
    <div className='page'>
      <PageHeader>
        <a className='page-header-link' href='manage.html' target='_blank' rel='noreferrer'>管理客户端</a>
      </PageHeader>
      <div className='card'>
        {status && <StatusBanner status={status} />}

        {status?.type === 'connecting' && (
          <div className='card-body'>
            <div className='warning-banner'>
              {icons.alert()}
              <div>
                允许此连接会将整个浏览器暴露给客户端，包括任何已登录的会话、Cookie，以及其他标签页和窗口中的内容。
                批准后，除非你在<a href='manage.html' target='_blank' rel='noreferrer'>管理客户端</a>页面轮换令牌并重启浏览器，
                否则客户端之后可能无需再次显示此对话框即可重新连接。
              </div>
            </div>

            {candidates && <>
              <div className='muted'>
                为此客户端选择一个标签组或若干标签页。
                {options.tabGroup && <> 稍后你可以将更多标签页拖入该客户端的标签组。</>}
              </div>
              {candidates.groups.length > 0 && (
                <div>
                  <h2 className='list-title'>标签组</h2>
                  <div className='list'>
                    {candidates.groups.map(group => (
                      <GroupItem
                        key={group.id}
                        group={group}
                        checked={selection.groupId === group.id}
                        onClick={() => toggleGroup(group.id)}
                      />
                    ))}
                  </div>
                </div>
              )}
              {candidates.tabs.length > 0 && (
                <div>
                  <h2 className='list-title'>标签页</h2>
                  <div className='list'>
                    {candidates.tabs.map(tab => (
                      <TabItem
                        key={tab.id}
                        tab={tab}
                        checked={!!selection.tabIds?.includes(tab.id!)}
                        onClick={() => toggleTab(tab.id!)}
                      />
                    ))}
                  </div>
                </div>
              )}
            </>}
          </div>
        )}

        {candidates && (
          <div className='card-footer'>
            <div className='muted'>{selectionSummary(selection)}</div>
            <Button variant='primary' onClick={() => connect(selection)}>允许</Button>
          </div>
        )}
      </div>
    </div>
  );
};

function selectionSummary(selection: Selection): string {
  if (selection.groupId !== undefined)
    return '已选择 1 个标签组。';
  const count = selection.tabIds?.length ?? 0;
  if (count)
    return count === 1 ? '已选择 1 个标签页。' : `已选择 ${count} 个标签页。`;
  return '未选择任何内容。客户端将获得一个新的空白标签页。';
}

// The colors that Chrome uses for tab groups.
const GROUP_COLORS: Record<string, string> = {
  grey: '#5f6368',
  blue: '#1a73e8',
  red: '#d93025',
  yellow: '#f9ab00',
  green: '#188038',
  pink: '#d01884',
  purple: '#a142f4',
  cyan: '#007b83',
  orange: '#fa903e',
};

const GroupItem: React.FC<{ group: CandidateGroup, checked: boolean, onClick: () => void }> = ({ group, checked, onClick }) => {
  return (
    <ListItem
      icon={<span className='tab-favicon group-dot' style={{ backgroundColor: GROUP_COLORS[group.color] }} />}
      title={group.title || '未命名标签组'}
      subtitle={`标签组，${group.tabs.length === 1 ? '1 个标签页' : `${group.tabs.length} 个标签页`}`}
      checked={checked}
      onClick={onClick}
    />
  );
};

const VersionMismatchError: React.FC<{ extensionVersion: string }> = ({ extensionVersion }) => {
  return (
    <div>
      DSH 客户端需要更新版本的扩展构建（当前已加载版本：{extensionVersion}）。{' '}
      请从 DSH Chrome 桥接器仓库运行 <code>tools/sync.ps1</code>，或在拉取最新构建后重新加载未打包的扩展程序。
    </div>
  );
};

const StatusBanner: React.FC<{ status: Status }> = ({ status }) => {
  return (
    <div className={`status-banner ${status.type}`}>
      {status.type === 'connected' && icons.check()}
      {status.type === 'error' && icons.cross()}
      {'versionMismatch' in status ? (
        <VersionMismatchError extensionVersion={status.versionMismatch.extensionVersion} />
      ) : (
        <div>{status.message}</div>
      )}
    </div>
  );
};

const container = document.getElementById('root');
if (container)
  createRoot(container).render(<ConnectApp />);
