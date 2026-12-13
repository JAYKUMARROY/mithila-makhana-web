"use client"
import React, { createContext, useContext, useState, useMemo, useSyncExternalStore, ReactNode } from 'react'

export interface CartItem {
  product: { id: string; name: string; slug: string; image_url: string; price: number };
  quantity: number;
  size?: string;
  price_at_time: number;
}

interface CartContextType {
  cartItems: CartItem[];
  isCartOpen: boolean;
  setIsCartOpen: (isOpen: boolean) => void;
  addToCart: (item: CartItem) => void;
  removeFromCart: (productId: string, size?: string) => void;
  updateQuantity: (productId: string, quantity: number, size?: string) => void;
  clearCart: () => void;
}

const CartContext = createContext<CartContextType | undefined>(undefined);

const CART_STORAGE_KEY = 'mithila_cart';
const cartListeners = new Set<() => void>();

function subscribeToCart(listener: () => void) {
  cartListeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === CART_STORAGE_KEY) listener();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    cartListeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

function readCartRaw(): string | null {
  try {
    return localStorage.getItem(CART_STORAGE_KEY);
  } catch {
    return null;
  }
}

function getServerCartRaw(): string | null {
  return null;
}

function parseCart(raw: string | null): CartItem[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((i): i is CartItem => {
      if (!i || typeof i !== 'object') return false;
      const item = i as Partial<CartItem>;
      return (
        !!item.product && typeof item.product === 'object' &&
        item.product.id != null &&
        typeof item.quantity === 'number' &&
        item.price_at_time != null && !isNaN(Number(item.price_at_time))
      );
    });
  } catch {
    return [];
  }
}

function updateStoredCart(updater: (prev: CartItem[]) => CartItem[]) {
  const next = updater(parseCart(readCartRaw()));
  try {
    localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // storage unavailable
  }
  cartListeners.forEach(l => l());
}

function sanitizeProduct(product: CartItem['product']) {
  return { id: product.id, name: product.name, slug: product.slug, image_url: product.image_url, price: product.price };
}

export function CartProvider({ children }: { children: ReactNode }) {
  const rawCart = useSyncExternalStore(subscribeToCart, readCartRaw, getServerCartRaw);
  const cartItems = useMemo(() => parseCart(rawCart), [rawCart]);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const setCartItems = updateStoredCart;

  const addToCart = (item: CartItem) => {
    const sanitized = { ...item, product: sanitizeProduct(item.product) };
    setCartItems((prev: CartItem[]) => {
      const existing = prev.find(i => i.product.id === sanitized.product.id && i.size === sanitized.size);
      if (existing) {
        const newQuantity = Math.min(existing.quantity + sanitized.quantity, 10);
        return prev.map(i => (i.product.id === sanitized.product.id && i.size === sanitized.size) ? { ...i, quantity: newQuantity } : i);
      }
      const newQuantity = Math.min(sanitized.quantity, 10);
      return [...prev, { ...sanitized, quantity: newQuantity }];
    });
    setIsCartOpen(true);
  };

  const removeFromCart = (productId: string, size?: string) => {
    setCartItems((prev: CartItem[]) => prev.filter(i => !(i.product.id === productId && i.size === size)));
  };

  const updateQuantity = (productId: string, quantity: number, size?: string) => {
    if (quantity <= 0) { removeFromCart(productId, size); return; }
    const newQuantity = Math.min(quantity, 10);
    setCartItems((prev: CartItem[]) => prev.map(i => (i.product.id === productId && i.size === size) ? { ...i, quantity: newQuantity } : i));
  };

  const clearCart = () => setCartItems(() => []);

  return (
    <CartContext.Provider value={{ cartItems, isCartOpen, setIsCartOpen, addToCart, removeFromCart, updateQuantity, clearCart }}>
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  const context = useContext(CartContext);
  if (!context) throw new Error('useCart must be used within a CartProvider');
  return context;
}
