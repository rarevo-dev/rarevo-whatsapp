import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import UpdateBar from '../UpdateBar.jsx';

const page = (v) => `<html><script type="module" crossorigin src="/assets/index-${v}.js"></script></html>`;
const live = (v, ok = true) => { global.fetch = vi.fn(async () => ({ ok, text: async () => page(v) })); };
const comeBack = () => act(async () => { document.dispatchEvent(new Event('visibilitychange')); });

describe('app update', () => {
  let tag; const extra = [];
  beforeEach(() => { sessionStorage.clear(); window.location.hash = '#/home'; tag = document.createElement('script'); tag.type = 'text/plain'; tag.setAttribute('src', '/assets/index-OLD.js'); document.head.append(tag); });
  afterEach(() => { tag.remove(); extra.splice(0).forEach(e => e.remove()); });
  const add = (html) => { const d = document.createElement('div'); d.innerHTML = html; document.body.append(d); extra.push(d); };

  it('does nothing when up to date or while the server restarts', async () => {
    const reload = vi.fn(); live('OLD'); render(<UpdateBar reload={reload} />); await comeBack();
    live('NEW', false); await comeBack();
    expect(reload).not.toHaveBeenCalled(); expect(screen.queryByText('Update')).toBeNull();
  });
  it('updates by itself when the app is opened again, only once per version', async () => {
    const reload = vi.fn(); live('OLD'); render(<UpdateBar reload={reload} />); await comeBack();
    live('NEW'); await comeBack(); await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    await comeBack(); await screen.findByText('Update'); expect(reload).toHaveBeenCalledTimes(1);
  });
  it.each([['a typed message', '<textarea>hello</textarea>'], ['an open window', '<div role="dialog"></div>']])('asks first when there is %s', async (_n, html) => {
    add(html); const reload = vi.fn(); live('NEW'); render(<UpdateBar reload={reload} />);
    await screen.findByText('Update'); expect(reload).not.toHaveBeenCalled();
  });
  it('asks first in the flow builder', async () => {
    window.location.hash = '#/chatbot-builder/5'; const reload = vi.fn(); live('NEW'); render(<UpdateBar reload={reload} />);
    await screen.findByText('Update'); expect(reload).not.toHaveBeenCalled();
  });
});
