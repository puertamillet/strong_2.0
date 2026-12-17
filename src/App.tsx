import { useLiveQuery } from 'dexie-react-hooks'
import { useLayoutEffect } from 'react'
import { HashRouter, NavLink, Route, Routes, useLocation, type Location } from 'react-router-dom'
import { CardioBar } from './components/CardioBar'
import { DialogHost } from './components/Dialog'
import { Icon } from './components/icons'
import { WorkoutBar } from './components/WorkoutBar'
import { useCardioAlarm, useCardioRun } from './lib/cardioRun'
import { useKeepAwakeSetting, useScreenWakeLock } from './lib/keepAwake'
import { useRestAlarm } from './lib/restTimer'
import { sheetBackground, type SheetState } from './lib/sheets'
import { getActiveWorkout } from './lib/workouts'
import { DashboardPage } from './pages/DashboardPage'
import { ExerciseDetailRoute } from './pages/ExerciseDetailPage'
import { ExercisesPage } from './pages/ExercisesPage'
import { HistoryPage } from './pages/HistoryPage'
import { SettingsPage } from './pages/SettingsPage'
import { StartPage } from './pages/StartPage'
import { CardioLogRoute } from './sheets/CardioLogSheet'
import { CardioRunRoute } from './sheets/CardioRunSheet'
import { CardioSessionRoute } from './sheets/CardioSessionSheet'
import { FilmingRoute } from './sheets/FilmingSheet'
import { TemplateRoute } from './sheets/TemplateSheet'
import { WorkoutRoute } from './sheets/WorkoutSheet'
import { WorkoutSummaryRoute } from './sheets/WorkoutSummarySheet'

function TabBar() {
  return (
    <nav className="tab-bar">
      <NavLink to="/panel">
        <Icon name="dashboard" />
        Panel
      </NavLink>
      <NavLink to="/" end>
        <Icon name="train" />
        Entrenar
      </NavLink>
      <NavLink to="/history">
        <Icon name="history" />
        Historial
      </NavLink>
      <NavLink to="/exercises">
        <Icon name="exercises" />
        Ejercicios
      </NavLink>
      <NavLink to="/settings">
        <Icon name="settings" />
        Ajustes
      </NavLink>
    </nav>
  )
}

/**
 * Tabs are pages; workouts, templates, past workouts, exercises, the exercises to film this week and
 * cardio (sessions, the one under way, those done) open as sheets over the tab they were opened from
 * (or over their default tab after a reload).
 */
function AppRoutes() {
  const location = useLocation()
  const sheetTab = sheetBackground(location.pathname)
  const background: Location =
    (location.state as SheetState | null)?.background ??
    (sheetTab ? { ...location, pathname: sheetTab, state: null } : location)
  // Each tab opens at the top, not where the last one was scrolled to (a sheet over it keeps it).
  useLayoutEffect(() => {
    window.scrollTo(0, 0)
  }, [background.pathname])

  return (
    <>
      <main className="app">
        <Routes location={background}>
          <Route path="/" element={<StartPage />} />
          <Route path="/panel" element={<DashboardPage />} />
          <Route path="/history" element={<HistoryPage />} />
          <Route path="/exercises" element={<ExercisesPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<StartPage />} />
        </Routes>
      </main>
      {sheetTab && (
        <Routes>
          <Route path="/workout/:id" element={<WorkoutRoute />} />
          <Route path="/templates/:id" element={<TemplateRoute />} />
          <Route path="/history/:id" element={<WorkoutSummaryRoute />} />
          <Route path="/exercises/:id" element={<ExerciseDetailRoute />} />
          <Route path="/filming" element={<FilmingRoute />} />
          <Route path="/cardio/:id" element={<CardioSessionRoute />} />
          <Route path="/cardio-run" element={<CardioRunRoute />} />
          <Route path="/history/cardio/:id" element={<CardioLogRoute />} />
        </Routes>
      )}
      <div className="bottom-bars">
        <CardioBar />
        <WorkoutBar />
      </div>
      <TabBar />
    </>
  )
}

export default function App() {
  const keepAwake = useKeepAwakeSetting()
  const training = useLiveQuery(async () => (await getActiveWorkout()) !== undefined, [])
  const cardio = useCardioRun() !== null
  useScreenWakeLock(keepAwake && (training === true || cardio))
  useRestAlarm()
  useCardioAlarm()

  return (
    <HashRouter>
      <AppRoutes />
      <DialogHost />
    </HashRouter>
  )
}
