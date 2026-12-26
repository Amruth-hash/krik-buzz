import { Link, Route, Routes } from 'react-router-dom';
import Navbar from './components/Navbar';
import ProtectedRoute from './components/ProtectedRoute';
import EmptyState from './components/EmptyState';
import Home from './pages/Home';
import Login from './pages/Login';
import Signup from './pages/Signup';
import MatchCentre from './pages/MatchCentre';
import Admin from './pages/Admin';
import Matches from './pages/Matches';
import FixtureDetail from './pages/FixtureDetail';
import Standings from './pages/Standings';

export default function App() {
  return (
    <>
      <a href="#main" className="skip-link">Skip to content</a>
      <Navbar />
      <main id="main">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/login" element={<Login />} />
          <Route path="/signup" element={<Signup />} />
          <Route path="/matches" element={<Matches />} />
          <Route path="/fixtures/:id" element={<FixtureDetail />} />
          <Route path="/standings" element={<Standings />} />
          <Route path="/match/:id" element={<MatchCentre />} />
          <Route path="/admin" element={<ProtectedRoute roles={['admin']}><Admin /></ProtectedRoute>} />
          <Route
            path="*"
            element={
              <div className="container">
                <EmptyState icon="🧭" title="Page not found"><Link to="/">Back to home</Link></EmptyState>
              </div>
            }
          />
        </Routes>
      </main>
    </>
  );
}
