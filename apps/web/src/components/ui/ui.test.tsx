import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SelectField } from './index';

describe('SelectField', () => {
  it('shows the current option and reports the chosen value, including an empty one', async () => {
    const onChange = vi.fn();
    const u = userEvent.setup();
    render(
      <SelectField
        label="Account"
        value="a1"
        onChange={onChange}
        options={[{ value: '', label: 'All accounts' }, { value: 'a1', label: 'Checking' }]}
      />,
    );
    const trigger = screen.getByRole('button', { name: /Account/ });
    expect(trigger).toHaveTextContent('Checking');
    await u.click(trigger);
    await u.click(await screen.findByRole('option', { name: 'All accounts' }));
    expect(onChange).toHaveBeenCalledWith('');
  });
});
