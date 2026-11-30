import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Pager, pageList } from './Pager';

describe('pageList', () => {
  it('lists every page when there are few', () => {
    expect(pageList(1, 5)).toEqual([1, 2, 3, 4, 5]);
  });
  it('keeps first, last and neighbours with gaps for many pages', () => {
    expect(pageList(1, 20)).toEqual([1, 2, 'gap', 20]);
    expect(pageList(10, 20)).toEqual([1, 'gap', 9, 10, 11, 'gap', 20]);
    expect(pageList(20, 20)).toEqual([1, 'gap', 19, 20]);
    expect(pageList(3, 20)).toEqual([1, 2, 3, 4, 'gap', 20]);
  });
});

describe('Pager', () => {
  it('summarises the range and moves between pages', async () => {
    const onPage = vi.fn();
    const u = userEvent.setup();
    render(<Pager page={2} pageSize={50} total={120} onPageChange={onPage} />);
    expect(screen.getByText('Showing 51–100 of 120')).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: /Next/ }));
    expect(onPage).toHaveBeenLastCalledWith(3);
    await u.click(screen.getByRole('button', { name: /Previous/ }));
    expect(onPage).toHaveBeenLastCalledWith(1);
    await u.click(screen.getByRole('button', { name: '3' }));
    expect(onPage).toHaveBeenLastCalledWith(3);
  });

  it('disables Previous on the first page and Next on the last', () => {
    const { rerender } = render(<Pager page={1} pageSize={50} total={120} onPageChange={() => {}} />);
    expect(screen.getByRole('button', { name: /Previous/ })).toBeDisabled();
    rerender(<Pager page={3} pageSize={50} total={120} onPageChange={() => {}} />);
    expect(screen.getByRole('button', { name: /Next/ })).toBeDisabled();
    expect(screen.getByText('Showing 101–120 of 120')).toBeInTheDocument();
  });

  it('renders nothing when everything fits in the smallest page size', () => {
    const { container } = render(<Pager page={1} pageSize={10} total={8} onPageChange={() => {}} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('offers 10 to 50 rows per page and keeps the choice visible on a single page', async () => {
    const onSize = vi.fn();
    const u = userEvent.setup();
    render(<Pager page={1} pageSize={50} total={30} onPageChange={() => {}} onPageSizeChange={onSize} />);
    expect(screen.getByText('Showing 1–30 of 30')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Next/ })).toBeNull();
    const trigger = screen.getByRole('button', { name: /Rows per page/ });
    expect(trigger).toHaveTextContent('50');
    await u.click(trigger);
    const options = await screen.findAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual(['10', '20', '30', '40', '50']);
    await u.click(screen.getByRole('option', { name: '20' }));
    expect(onSize).toHaveBeenCalledWith(20);
  });
});
