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

  it('renders nothing when everything fits on one page', () => {
    const { container } = render(<Pager page={1} pageSize={50} total={30} onPageChange={() => {}} />);
    expect(container).toBeEmptyDOMElement();
  });
});
