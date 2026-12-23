import React from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { useAuth } from './context/auth';
import PillNav from './components/ui/Navbar';

function App() {
  const { logoutUser } = useAuth();
  const location = useLocation();

  return (
    <div style={{ fontFamily: 'sans-serif', minHeight: '100vh' }} className='relative flex min-h-screen w-full flex-col'>


      <div className="fixed left-1/2 top-3 z-50 -translate-x-1/2">
        <PillNav
          className='whitespace-nowrap'
              
          // logo={logo}
          logoAlt="EasyDocs"
          items={[
            { label: 'Dashboard', href: '/dashboard' },
            { label: 'Boards', href: '/boards' },
            { label: 'Logout', onClick: logoutUser },
          ]}
          activeHref={location.pathname} 
          itemStyle="plane"
          hoverEffect="fill"
          indicator="dot"
          layout="split"
          surface="glass"
          size="md"
          bounce={0.3}
          stretch={0.5}
          collapse="auto"
          intro
        />
      </div>

      {/* Dynamic Page Content */}
      <main className="relative z-0 min-h-screen w-full flex-1">
        <Outlet />
      </main>
    </div>
  );
}

export default App;