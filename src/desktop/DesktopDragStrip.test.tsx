/* eslint-disable testing-library/no-container, testing-library/no-node-access -- the strip is decorative and has no role */
import { render } from '@testing-library/react';
import { DesktopDragStrip } from './DesktopDragStrip';

afterEach(() => { delete window.gfcDesktop; });

it('darkens the caption buttons to match the agreement backdrop', () => {
  const setTitleBarTheme = jest.fn();
  window.gfcDesktop = { setTitleBarTheme } as unknown as typeof window.gfcDesktop;
  const { container } = render(<DesktopDragStrip />);
  expect(setTitleBarTheme).toHaveBeenCalledWith('dark');
  expect(container.querySelector('.desktop-drag-strip')).not.toBeNull();
});

it('renders nothing in a browser', () => {
  const { container } = render(<DesktopDragStrip />);
  expect(container).toBeEmptyDOMElement();
});
