import { BrowserRouter, Routes, Route } from 'react-router-dom';
import Layout from './components/Layout';
import Dashboard from './pages/Dashboard';
import ActivityList from './pages/ActivityList';
import TrainingPlan from './pages/TrainingPlan';
import AiReports from './pages/AiReports';
import DataManagement from './pages/DataManagement';

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Layout />}>
          <Route index element={<Dashboard />} />
          <Route path="activities" element={<ActivityList />} />
          <Route path="plan" element={<TrainingPlan />} />
          <Route path="ai" element={<AiReports />} />
          <Route path="settings" element={<DataManagement />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}

export default App;
