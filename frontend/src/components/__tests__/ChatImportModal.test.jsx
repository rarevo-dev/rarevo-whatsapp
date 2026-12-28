import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ChatImportModal from '../ChatImportModal.jsx';

vi.mock('../../api.js', () => ({ api: { chatImport: { status: vi.fn(), preview: vi.fn(), add: vi.fn(), request: vi.fn(), checkFile: vi.fn(), addFile: vi.fn() } } }));
import { api } from '../../api.js';
const WA = '919000000001';
const status = (extra) => ({ timezone: 'Asia/Kolkata', numbers: [{ waNumber: WA, status: null, progress: 0, messages: 0, ...extra }] });

describe('Get old chats', () => {
  beforeEach(() => vi.clearAllMocks());

  it('adds only the chats that are ticked, for the chosen dates', async () => {
    api.chatImport.status.mockResolvedValue(status({ status: 'complete', messages: 5, firstAt: '2026-12-01T04:30:00Z', lastAt: '2026-12-28T04:30:00Z' }));
    api.chatImport.preview.mockResolvedValue({ chats: [
      { contact_number: '1', name: 'Asha', messages: 2, already: 0 }, { contact_number: '2', name: 'Ravi', messages: 1, already: 0 }, { contact_number: '3', name: 'Old', messages: 1, already: 1 }] });
    api.chatImport.add.mockResolvedValue({ added: 2, chats: 1 });
    const onAdded = vi.fn();
    render(<ChatImportModal waNumber={WA} onClose={() => {}} onAdded={onAdded} />);
    await userEvent.click(await screen.findByText('Show chats'));
    await userEvent.click(await screen.findByLabelText(/Ravi/));
    expect(screen.getByLabelText(/Old/)).toBeDisabled();
    await userEvent.click(screen.getByText('Add 1 chat'));
    await screen.findByText('2 messages added to Chats.');
    expect(api.chatImport.add.mock.calls[0][0].contacts).toEqual(['1']);
    expect(onAdded).toHaveBeenCalled();
  });

  it('asks before using the one-time request', async () => {
    api.chatImport.status.mockResolvedValue(status());
    api.chatImport.request.mockResolvedValue({ ok: true });
    render(<ChatImportModal waNumber={WA} onClose={() => {}} />);
    await userEvent.click(await screen.findByText('Request chats from Meta'));
    expect(api.chatImport.request).not.toHaveBeenCalled();
    await userEvent.click(screen.getByText('Yes, request now'));
    await waitFor(() => expect(api.chatImport.request).toHaveBeenCalledWith(WA));
  });

  it('needs the business name and customer number for a file', async () => {
    api.chatImport.status.mockResolvedValue(status());
    api.chatImport.checkFile.mockResolvedValue({ senders: ['Asha', 'Rarevo'], messages: 4, from: '2026-12-17', to: '2026-12-28' });
    api.chatImport.addFile.mockResolvedValue({ added: 3, skipped: 1 });
    render(<ChatImportModal waNumber={WA} onClose={() => {}} />);
    await userEvent.click(await screen.findByText('From an exported file'));
    await userEvent.upload(screen.getByLabelText('Exported chat file'), new File(['x'], 'chat.txt', { type: 'text/plain' }));
    const add = await screen.findByText('Add to Chats');
    expect(add.closest('button')).toBeDisabled();
    await userEvent.click(screen.getByLabelText('Rarevo'));
    await userEvent.type(screen.getByPlaceholderText('919876543210'), '919876543210');
    await userEvent.click(add);
    await screen.findByText('3 messages added to Chats. 1 message already in Rarevo.');
    expect(api.chatImport.addFile.mock.calls[0][1]).toMatchObject({ businessSender: 'Rarevo', contactNumber: '919876543210', from: '2026-12-17', to: '2026-12-28' });
  });
});
