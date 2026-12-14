/**
 * Winter page tests. The workspace is stubbed because the page itself only
 * owns the full-height route frame.
 */
import { render, screen } from '@testing-library/react';
import { WinterPage } from './WinterPage';

jest.mock('../components/Winter/WinterWorkspace', () => ({
  WinterWorkspace: () => <div>Winter workspace mock</div>,
}));

describe('WinterPage', () => {
  it('renders the Winter workspace inside the page frame', () => {
    render(<WinterPage />);

    expect(screen.getByTestId('winter-page')).toBeInTheDocument();
    expect(screen.getByText('Winter workspace mock')).toBeInTheDocument();
  });
});
