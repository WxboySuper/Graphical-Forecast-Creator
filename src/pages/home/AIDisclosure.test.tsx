/**
 * AI disclosure behaviour: the problem-reporting sentence offers the in-app
 * feedback form first (when feedback is enabled), then the GFC Support Discord,
 * then GitHub Issues. Where feedback is off, only Discord and GitHub are offered.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import AIDisclosure from './AIDisclosure';
import { FeedbackProvider } from '../../components/Feedback/FeedbackContext';

const mockFeedbackEnabled = jest.fn(() => true);

jest.mock('../../config/feedback', () => ({
  isFeedbackEnabled: () => mockFeedbackEnabled(),
}));

describe.each(['card', 'footer'] as const)('AIDisclosure (%s variant)', (variant) => {
  beforeEach(() => {
    mockFeedbackEnabled.mockReturnValue(true);
  });

  test('offers the feedback form first, then Discord, then GitHub Issues', () => {
    const openFeedback = jest.fn();
    const { container } = render(
      <FeedbackProvider openFeedback={openFeedback}>
        <AIDisclosure variant={variant} />
      </FeedbackProvider>
    );

    const feedbackButton = screen.getByRole('button', { name: 'feedback form' });
    const discord = screen.getByRole('link', { name: 'GFC Support Discord' });
    const github = screen.getByRole('link', { name: 'GitHub Issues' });

    expect(feedbackButton.compareDocumentPosition(discord) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(discord.compareDocumentPosition(github) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(container).toHaveTextContent(
      'If you encounter a problem, please send it through the feedback form. You can also use the GFC Support Discord, or GitHub Issues.'
    );
  });

  test('the feedback form button opens the feedback dialog', () => {
    const openFeedback = jest.fn();
    render(
      <FeedbackProvider openFeedback={openFeedback}>
        <AIDisclosure variant={variant} />
      </FeedbackProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: 'feedback form' }));
    expect(openFeedback).toHaveBeenCalledTimes(1);
  });

  test('keeps the Discord and GitHub links with their existing targets', () => {
    render(<AIDisclosure variant={variant} />);

    expect(screen.getByRole('link', { name: 'GFC Support Discord' })).toHaveAttribute(
      'href',
      'https://discord.gg/SGk37rg8sz'
    );
    expect(screen.getByRole('link', { name: 'GitHub Issues' })).toHaveAttribute(
      'href',
      'https://github.com/WxboySuper/Graphical-Forecast-Creator/issues'
    );
  });

  test('without feedback enabled, offers only Discord then GitHub Issues', () => {
    mockFeedbackEnabled.mockReturnValue(false);
    const { container } = render(<AIDisclosure variant={variant} />);

    expect(screen.queryByRole('button', { name: 'feedback form' })).not.toBeInTheDocument();
    expect(container.textContent).not.toMatch(/feedback form/i);

    const discord = screen.getByRole('link', { name: 'GFC Support Discord' });
    const github = screen.getByRole('link', { name: 'GitHub Issues' });
    expect(discord.compareDocumentPosition(github) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(container).toHaveTextContent(
      'If you encounter a problem, please report it via the GFC Support Discord or GitHub Issues.'
    );
  });
});
