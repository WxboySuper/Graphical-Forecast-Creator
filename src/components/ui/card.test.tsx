/**
 * Card primitive tests. Verify each converted card wrapper forwards its ref to
 * the element it renders.
 */
import { createRef } from 'react';
import { render, screen } from '@testing-library/react';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from './card';

describe('Card primitives', () => {
  it('forwards refs for every card section', () => {
    const cardRef = createRef<HTMLDivElement>();
    const headerRef = createRef<HTMLDivElement>();
    const titleRef = createRef<HTMLHeadingElement>();
    const descriptionRef = createRef<HTMLParagraphElement>();
    const contentRef = createRef<HTMLDivElement>();
    const footerRef = createRef<HTMLDivElement>();

    render(
      <>
        <Card ref={cardRef} data-testid="card" />
        <CardHeader ref={headerRef} data-testid="card-header" />
        <CardTitle ref={titleRef}>Forecast card</CardTitle>
        <CardDescription ref={descriptionRef}>Supporting text</CardDescription>
        <CardContent ref={contentRef} data-testid="card-content" />
        <CardFooter ref={footerRef} data-testid="card-footer" />
      </>
    );

    expect(cardRef.current).toBe(screen.getByTestId('card'));
    expect(headerRef.current).toBe(screen.getByTestId('card-header'));
    expect(titleRef.current).toBe(screen.getByRole('heading', { name: 'Forecast card' }));
    expect(descriptionRef.current).toBe(screen.getByText('Supporting text'));
    expect(contentRef.current).toBe(screen.getByTestId('card-content'));
    expect(footerRef.current).toBe(screen.getByTestId('card-footer'));
  });
});
