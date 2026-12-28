import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes } from 'react-router';
import { HomeRoute } from './HomeRoute';

const renderAt = () => render(
  <MemoryRouter initialEntries={['/']}>
    <Routes>
      <Route path="/" element={<HomeRoute home={<p>home page</p>} workspacePath="/forecast" />} />
      <Route path="/forecast" element={<Link to="/">Home</Link>} />
    </Routes>
  </MemoryRouter>,
);

afterEach(() => { delete window.gfcDesktop; });

test('the browser shows the home page', () => {
  renderAt();
  expect(screen.getByText('home page')).toBeInTheDocument();
});

test('the desktop app opens in the forecast workspace and can still go Home', () => {
  window.gfcDesktop = {} as Window['gfcDesktop'];
  renderAt();
  fireEvent.click(screen.getByRole('link', { name: 'Home' }));
  expect(screen.getByText('home page')).toBeInTheDocument();
});
