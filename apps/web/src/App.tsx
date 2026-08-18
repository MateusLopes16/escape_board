import { Navigate, Route, Routes } from 'react-router-dom';
import { Role } from '@enigm/shared';
import { Layout } from './components/Layout';
import { RequireRole } from './components/RequireRole';
import { Login } from './pages/Login';
import { PlayerBoard } from './pages/PlayerBoard';
import { GameMaster } from './pages/GameMaster';
import { Admin } from './pages/Admin';

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />

      <Route element={<Layout />}>
        <Route element={<RequireRole role={Role.PLAYER} />}>
          <Route index element={<PlayerBoard />} />
        </Route>

        <Route element={<RequireRole role={Role.GAME_MASTER} />}>
          <Route path="gm" element={<GameMaster />} />
        </Route>

        <Route element={<RequireRole role={Role.OWNER} />}>
          <Route path="admin" element={<Admin />} />
        </Route>
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
