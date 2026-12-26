import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import Layout from './components/Layout'
import LoginPage from './pages/LoginPage'
import NewTicketPage from './pages/NewTicketPage'
import RegisterPage from './pages/RegisterPage'
import StatsPage from './pages/StatsPage'
import TicketDetailPage from './pages/TicketDetailPage'
import TicketsPage from './pages/TicketsPage'
import './styles.css'

const root = document.querySelector('#root')
if (!root) {
  throw new Error('index.html sem o elemento #root')
}

createRoot(root).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route element={<LoginPage />} path="/login" />
        <Route element={<RegisterPage />} path="/register" />
        <Route element={<Layout />}>
          <Route element={<TicketsPage />} path="/tickets" />
          <Route element={<NewTicketPage />} path="/tickets/new" />
          <Route element={<TicketDetailPage />} path="/tickets/:id" />
          <Route element={<StatsPage />} path="/stats" />
        </Route>
        <Route element={<Navigate replace to="/tickets" />} path="*" />
      </Routes>
    </BrowserRouter>
  </StrictMode>,
)
