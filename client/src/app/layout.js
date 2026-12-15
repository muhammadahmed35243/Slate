import { DM_Sans, Syne } from 'next/font/google';
import { StoreProvider } from '@/store/StoreProvider';
import { Toaster } from '@/components/ui/Toast';
import './globals.css';

const dmSans = DM_Sans({ variable: '--font-dm-sans', subsets: ['latin'] });
const syne = Syne({ variable: '--font-syne', subsets: ['latin'] });

export const metadata = {
  title: { default: 'Slate: AI front desk for your business', template: '%s | Slate' },
  description:
    'Slate turns your website into an AI front desk that answers questions, captures leads and books appointments.',
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body className={`${dmSans.variable} ${syne.variable} antialiased`}>
        <StoreProvider>
          {children}
          <Toaster />
        </StoreProvider>
      </body>
    </html>
  );
}
