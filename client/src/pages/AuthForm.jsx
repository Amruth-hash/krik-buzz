import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { errorMessage } from '../api/client';
import { useAuth } from '../context/AuthContext';

export default function AuthForm({ mode }) {
  const isSignup = mode === 'signup';
  const { login, signup } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setError(null);
    if (isSignup && form.name.trim().length < 2) return setError('Please enter your name (at least 2 characters).');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) return setError('Please enter a valid email address.');
    if (form.password.length < 6) return setError('Password must be at least 6 characters.');
    setBusy(true);
    try {
      if (isSignup) await signup(form.name.trim(), form.email.trim(), form.password);
      else await login(form.email.trim(), form.password);
      navigate(location.state?.from || '/match/demo', { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="container narrow">
      <form className="card form" onSubmit={submit} noValidate>
        <h1>{isSignup ? 'Create your account' : 'Welcome back'}</h1>
        {error && <div className="alert alert-error" role="alert">{error}</div>}
        {isSignup && (
          <label>
            Name
            <input value={form.name} onChange={set('name')} autoComplete="name" required />
          </label>
        )}
        <label>
          Email
          <input type="email" value={form.email} onChange={set('email')} autoComplete="email" required />
        </label>
        <label>
          Password
          <input type="password" value={form.password} onChange={set('password')} autoComplete={isSignup ? 'new-password' : 'current-password'} required />
        </label>
        <button className="btn btn-accent btn-large" disabled={busy}>
          {busy ? 'Please wait…' : isSignup ? 'Sign up' : 'Log in'}
        </button>
        <p className="muted">
          {isSignup ? <>Already have an account? <Link to="/login">Log in</Link></> : <>New here? <Link to="/signup">Create an account</Link></>}
        </p>
        {!isSignup && (
          <div className="demo-accounts">
            <p className="small muted">Demo accounts</p>
            <button type="button" className="btn btn-chip" onClick={() => setForm({ name: '', email: 'fan@krikbuzz.test', password: 'Fan@12345' })}>Fill fan</button>
            <button type="button" className="btn btn-chip" onClick={() => setForm({ name: '', email: 'admin@krikbuzz.test', password: 'Admin@12345' })}>Fill admin</button>
          </div>
        )}
      </form>
    </div>
  );
}
