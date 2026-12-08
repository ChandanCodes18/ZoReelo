import React from 'react'
import './App.css'
import Approutes from './routes/Approutes'
import { CartProvider } from './context/CartContext'
import { AuthProvider } from './context/AuthContext'

function App() {
  return (
    <AuthProvider>
      <CartProvider>
        <Approutes />
      </CartProvider>
    </AuthProvider>
  )
}

export default App
