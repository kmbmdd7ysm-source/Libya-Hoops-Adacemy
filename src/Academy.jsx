import { LanguageProvider } from './context/LanguageContext';
import { CookieProvider } from './context/CookieContext';
import { CartProvider } from './context/CartContext';
import { CompareProvider } from './context/CompareContext';
import { AuthProvider } from './context/AuthContext';
import { UserDataProvider } from './context/UserDataContext';
import { CommerceProvider } from './context/CommerceContext';
import App from './App';

export default function Academy() {
  return (
    <LanguageProvider>
      <CookieProvider>
        <AuthProvider>
          <CommerceProvider>
            <CompareProvider>
              <CartProvider>
                <UserDataProvider>
                  <App />
                </UserDataProvider>
              </CartProvider>
            </CompareProvider>
          </CommerceProvider>
        </AuthProvider>
      </CookieProvider>
    </LanguageProvider>
  );
}
