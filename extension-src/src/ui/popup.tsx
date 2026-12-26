import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './colors.css';
import './popup.css';

import type { PageMessage, PopupState } from '../types';

type PopupResponse = {
  success: boolean;
  error?: string;
  popup?: PopupState;
  autoReloadOnUpdate?: boolean;
  version?: string;
  buildId?: string;
  excluded?: boolean;
  reloaded?: boolean;
};

type PopupInfo = {
  popup: PopupState;
  autoReloadOnUpdate: boolean;
  version: string;
  buildId: string;
};

type BusyAction = 'exclude' | 'reload' | 'setting' | 'manage' | null;

type Feedback = {
  kind: 'success' | 'error';
  text: string;
};

function errorText(error: unknown): string {
  if (error instanceof Error && error.message)
    return error.message;
  return '操作失败，请稍后重试。';
}

async function sendMessage(message: PageMessage): Promise<PopupResponse> {
  let response: PopupResponse | undefined;
  try {
    response = await chrome.runtime.sendMessage(message) as PopupResponse | undefined;
  } catch (error) {
    console.warn('DSH Chrome 桥接器弹窗：无法连接扩展后台', error);
    throw new Error('无法连接到扩展后台，请重新打开弹窗后重试。');
  }
  if (!response)
    throw new Error('扩展后台没有返回结果，请重试。');
  if (!response.success) {
    const message = response.error || '';
    if (/[\u3400-\u9fff]/.test(message))
      throw new Error(message);
    console.warn('DSH Chrome 桥接器弹窗：扩展后台返回错误', response.error);
    throw new Error('操作失败，请稍后重试。');
  }
  return response;
}

async function fetchPopupInfo(tabId: number | undefined): Promise<PopupInfo> {
  const response = await sendMessage({ type: 'getPopupState', tabId });
  if (!response.popup || typeof response.autoReloadOnUpdate !== 'boolean')
    throw new Error('扩展后台返回的状态不完整，请重试。');
  return {
    popup: response.popup,
    autoReloadOnUpdate: response.autoReloadOnUpdate,
    version: response.version || chrome.runtime.getManifest().version,
    buildId: response.buildId || '',
  };
}

const PopupApp: React.FC = () => {
  const [tabId, setTabId] = useState<number | undefined>();
  const [info, setInfo] = useState<PopupInfo | null>(null);
  const [loadError, setLoadError] = useState('');
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [busy, setBusy] = useState<BusyAction>(null);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        const activeTabId = typeof tab?.id === 'number' ? tab.id : undefined;
        const next = await fetchPopupInfo(activeTabId);
        if (!alive)
          return;
        setTabId(activeTabId);
        setInfo(next);
      } catch (error) {
        if (alive)
          setLoadError(errorText(error));
      }
    })();
    return () => { alive = false; };
  }, []);

  const excludeCurrentTab = async () => {
    if (busy || tabId === undefined || !info?.popup.controlled)
      return;
    setBusy('exclude');
    setFeedback(null);
    try {
      const response = await sendMessage({ type: 'excludeTab', tabId });
      setFeedback({
        kind: 'success',
        text: response.excluded
          ? '已停止控制当前网页，并将该标签页移出 DSH 标签组。'
          : '当前网页本来就不受 DSH 控制。',
      });
      try {
        setInfo(await fetchPopupInfo(tabId));
      } catch (error) {
        console.warn('DSH Chrome 桥接器弹窗：刷新状态失败', error);
      }
    } catch (error) {
      setFeedback({ kind: 'error', text: errorText(error) });
    } finally {
      setBusy(null);
    }
  };

  const hardReloadCurrentTab = async () => {
    if (busy || tabId === undefined || !info?.popup.reloadable)
      return;
    setBusy('reload');
    setFeedback(null);
    try {
      await sendMessage({ type: 'hardReloadTab', tabId });
      setFeedback({ kind: 'success', text: '已强制刷新当前网页，本次加载会忽略缓存。' });
    } catch (error) {
      setFeedback({ kind: 'error', text: errorText(error) });
    } finally {
      setBusy(null);
    }
  };

  const changeAutoReload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    if (busy || !info)
      return;
    const enabled = event.target.checked;
    const previous = info.autoReloadOnUpdate;
    setBusy('setting');
    setFeedback(null);
    setInfo({ ...info, autoReloadOnUpdate: enabled });
    try {
      const response = await sendMessage({ type: 'setAutoReload', enabled });
      const actual = response.autoReloadOnUpdate ?? enabled;
      setInfo(current => current ? { ...current, autoReloadOnUpdate: actual } : current);
      setFeedback({
        kind: 'success',
        text: actual
          ? '已开启同步更新后的自动重载。'
          : '已关闭同步更新后的自动重载，可随时在这里重新开启。',
      });
    } catch (error) {
      setInfo(current => current ? { ...current, autoReloadOnUpdate: previous } : current);
      setFeedback({ kind: 'error', text: errorText(error) });
    } finally {
      setBusy(null);
    }
  };

  const openManagePage = async () => {
    if (busy)
      return;
    setBusy('manage');
    setFeedback(null);
    try {
      await sendMessage({ type: 'openManage' });
      window.close();
    } catch (error) {
      setFeedback({ kind: 'error', text: errorText(error) });
      setBusy(null);
    }
  };

  const renderHeader = () => (
    <header className='popup-header'>
      <img className='popup-logo' src='icons/icon-32.png' alt='' />
      <div className='popup-heading'>
        <h1 className='popup-title'>DSH Chrome 桥接器</h1>
        <div className='popup-meta'>
          {info ? `版本 ${info.version}${info.buildId ? ` · 构建 ${info.buildId}` : ''}` : '快捷操作'}
        </div>
      </div>
    </header>
  );

  if (!info && !loadError) {
    return (
      <div className='popup'>
        {renderHeader()}
        <div className='popup-card popup-loading' role='status'>正在读取当前网页状态…</div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className='popup'>
        {renderHeader()}
        <div className='popup-card'>
          <div className='popup-feedback error' role='alert'>{loadError}</div>
          <button type='button' className='button default popup-action' onClick={() => window.location.reload()}>重新读取</button>
        </div>
      </div>
    );
  }

  if (!info)
    return null;

  const { popup } = info;
  const controlled = popup.tabFound && popup.controlled;
  const reloadable = popup.tabFound && popup.reloadable;
  const controller = popup.groupTitle
    ? `标签组「${popup.groupTitle}」对应的 DSH 会话`
    : `DSH 会话「${popup.clientName || '未知客户端'}」`;

  return (
    <div className='popup'>
      {renderHeader()}

      {feedback && (
        <div className={`popup-feedback ${feedback.kind}`} role={feedback.kind === 'error' ? 'alert' : 'status'}>
          {feedback.text}
        </div>
      )}

      <section className='popup-card' aria-labelledby='popup-current-page'>
        <div className='popup-card-header'>
          <h2 id='popup-current-page' className='popup-card-title'>当前网页</h2>
          <span className={`popup-badge ${controlled ? 'controlled' : 'uncontrolled'}`}>
            {controlled ? '受 DSH 控制' : '不受控制'}
          </span>
        </div>

        {popup.tabFound ? (
          <>
            <div className='popup-tab-title' title={popup.tabTitle}>{popup.tabTitle || '未命名标签页'}</div>
            <p className='popup-description'>
              {controlled
                ? `此网页正由${controller}控制。停止控制只会解除当前标签页，不影响其他标签页。`
                : '此网页不会由 DSH 控制。只有位于 DSH 标签组中的标签页才会被自动化操作。'}
            </p>
            <div className='popup-actions'>
              <button
                type='button'
                className='button default popup-action'
                disabled={!controlled || busy !== null}
                onClick={() => void excludeCurrentTab()}
              >
                {busy === 'exclude' ? '正在解除…' : '不控制此网页'}
              </button>
              <button
                type='button'
                className='button primary popup-action'
                disabled={!reloadable || busy !== null}
                onClick={() => void hardReloadCurrentTab()}
              >
                {busy === 'reload' ? '正在刷新…' : '强制刷新网页'}
              </button>
            </div>
            {!reloadable && <p className='popup-note'>当前标签页类型不支持强制刷新；该操作仅适用于普通网页和本地文件。</p>}
          </>
        ) : (
          <p className='popup-description'>无法读取当前标签页，可能它刚刚被关闭。请重新打开弹窗。</p>
        )}
      </section>

      <section className='popup-card' aria-labelledby='popup-quick-settings'>
        <h2 id='popup-quick-settings' className='popup-card-title'>快捷设置</h2>
        <label className='popup-setting' htmlFor='popup-auto-reload'>
          <span className='popup-setting-text'>
            <span className='popup-setting-title'>同步更新后自动重载扩展</span>
            <span className='popup-setting-description'>Git 同步发现新构建且没有客户端连接时自动重载；关闭后只显示「更新」提示。</span>
          </span>
          <input
            id='popup-auto-reload'
            className='popup-checkbox'
            type='checkbox'
            role='switch'
            checked={info.autoReloadOnUpdate}
            disabled={busy !== null}
            onChange={event => void changeAutoReload(event)}
          />
        </label>
      </section>

      <footer className='popup-footer'>
        <button type='button' className='popup-link-button' disabled={busy !== null} onClick={() => void openManagePage()}>
          打开管理页面
        </button>
        <span className='popup-clients'>
          {popup.connectedClients > 0 ? `已连接 ${popup.connectedClients} 个客户端` : '当前没有已连接的客户端'}
        </span>
      </footer>
    </div>
  );
};

const container = document.getElementById('root');
if (container)
  createRoot(container).render(<PopupApp />);
