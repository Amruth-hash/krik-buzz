import api from './client';

const data = (r) => r.data;

// auth
export const signup = (body) => api.post('/auth/signup', body).then(data);
export const login = (body) => api.post('/auth/login', body).then(data);
export const fetchMe = () => api.get('/auth/me').then(data);

// matches
export const getMatches = () => api.get('/matches').then(data);
export const getMatch = (id) => api.get(`/matches/${id}`).then(data);
export const getBalls = (id, params = {}) => api.get(`/matches/${id}/balls`, { params }).then(data);

// predictions + leaderboard
export const postPrediction = (id, body) => api.post(`/matches/${id}/predictions`, body).then(data);
export const getMyPredictions = (id) => api.get(`/matches/${id}/predictions/me`).then(data);
export const getLeaderboard = (id) => api.get(`/matches/${id}/leaderboard`).then(data);

// chat + ask
export const getChat = (id) => api.get(`/matches/${id}/chat`).then(data);
export const postChat = (id, text) => api.post(`/matches/${id}/chat`, { text }).then(data);
export const askMatch = (id, question) => api.post(`/matches/${id}/ask`, { question }).then(data);

// admin
export const simulate = (id, body) => api.post(`/matches/${id}/simulate`, body).then(data);

// scorecard + AI innings summaries
export const getScorecard = (id, params = {}) => api.get(`/matches/${id}/scorecard`, { params }).then(data);
export const getSummaries = (id) => api.get(`/matches/${id}/summaries`).then(data);

// league: fixtures (history + schedule), standings, teams
export const getFixtures = (params = {}) => api.get('/fixtures', { params }).then(data);
export const getFixture = (id) => api.get(`/fixtures/${id}`).then(data);
export const getStandings = () => api.get('/standings').then(data);
export const getTeams = () => api.get('/teams').then(data);
export const createFixture = (body) => api.post('/fixtures', body).then(data);
export const deleteFixture = (id) => api.delete(`/fixtures/${id}`).then(data);
