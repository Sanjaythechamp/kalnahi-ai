import { Anek_Devanagari, Anek_Latin } from 'next/font/google';
import './globals.css';
import Splash from './Splash';
// One family drawn across both scripts, because Hindi and English share a sentence here.
const latin = Anek_Latin({ subsets: ['latin'], display: 'swap', variable: '--font-latin' });
const deva = Anek_Devanagari({ subsets: ['devanagari'], display: 'swap', variable: '--font-deva' });
export const metadata = {
  title: 'kalNahi AI',
  description: 'Delegate a task, review the plan and track the result.',
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    // The opening animation's script and the theme both set a class on <html> before React takes over.
    <html lang="en" className={latin.variable + ' ' + deva.variable} suppressHydrationWarning>
      <body>
        <Splash />
        {children}
      </body>
    </html>
  );
}
