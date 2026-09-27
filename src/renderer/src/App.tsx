import POSApp from './pos/POSApp'
import MenuDisplay from './menu-display/MenuDisplay'
import OrdersDisplay from './orders-display/OrdersDisplay'
import CompleterScreen from './orders-display/CompleterScreen'

export default function App(): React.JSX.Element {
  const path = window.location.pathname
  if (path.startsWith('/menu')) return <MenuDisplay />
  if (path.startsWith('/pedidos')) return <OrdersDisplay />
  if (path.startsWith('/completar')) return <CompleterScreen />
  return <POSApp />
}