import { Link } from 'react-router-dom';
import { cartItemDestination } from '../../utils/cartNavigation';

export default function CartLineLink({ item, className, onClick, children }) {
  const destination = cartItemDestination(item);
  return destination ? (
    <Link to={destination} className={className} onClick={onClick}>
      {children}
    </Link>
  ) : (
    <span className={className}>{children}</span>
  );
}
