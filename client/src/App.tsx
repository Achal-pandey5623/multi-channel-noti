import { useState } from 'react'
import heroImg from './assets/hero.png'
import reactLogo from './assets/react.svg'
import viteLogo from './assets/vite.svg'
import './App.css'
type Notification = {
  id: number
  message: string
  type: 'info' | 'success' | 'warning' | 'error'
  timestamp: string
}

function App() {
  
  const [notifications, setNotifications] = useState<Notification[]>([])
  const [message, setMessage] = useState('')
  const [channel, setChannel] = useState<'email' | 'sms'>('email')  
  async function sendNotification() {
    try {
      const response = await fetch('http://localhost:3000/api/notifications', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ message, channel }),
      })
      if (!response.ok) {
        throw new Error('Failed to send notification')
      }
      const data = await response.json()
      setNotifications((prev) => [...prev, { ...data, type: 'info', timestamp: new Date().toISOString() }])
      setMessage('')
    } catch (error) {
      console.error(error)
    }
  }

  return (
    <div className="App">
      <h1>Notification System</h1>
      <div>
        <input
          type="text"
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Enter your message"
        />
        <select value={channel} onChange={(e) => setChannel(e.target.value as 'email' | 'sms')}>
          <option value="email">Email</option>
          <option value="sms">SMS</option>
        </select>
        <button onClick={sendNotification}>Send Notification</button>
      </div>
      <div>
        <h2>Notifications</h2>
        <ul>
          {notifications.map((notification) => (
            <li key={notification.id}>
              [{notification.timestamp}] ({notification.type}) {notification.message} - Channel: {channel}
            </li>
          ))}
        </ul>
      </div>
    </div>
  ) 




  
}

export default App
