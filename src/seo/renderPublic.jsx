import React from 'react';
import { renderToString } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import { LanguageProvider } from '../i18n/LanguageContext';
import { LandingPage } from '../features/landing/LandingPage';
import { LegalPage } from '../features/legal/LegalPage';
import { GUIDE_PATHS, GuidePage } from '../features/seo/GuidePage';

// Only public, anonymous content is rendered. This never restores an account,
// reads a database, or requests messages, purchases or other private data.
export const renderPublic = (path) => {
  let content;
  if (path === '/') {
    content = <LandingPage onEnter={() => {}} />;
  } else if (GUIDE_PATHS.includes(path)) {
    content = <GuidePage slug={path.slice(1)} />;
  } else {
    content = <LegalPage type={path.slice(1)} />;
  }

  return renderToString(
    <LanguageProvider initialLang="en">
      <StaticRouter location={path}>
        {content}
      </StaticRouter>
    </LanguageProvider>
  );
};
