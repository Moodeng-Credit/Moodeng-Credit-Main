import { connect, disconnect, getAccount, mock, writeContract } from '@wagmi/core';
import { erc20Abi } from 'viem';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// A browser that was connected on an earlier visit: wagmi kept the wallet's name, never its functions.
const OLD = '0x1111111111111111111111111111111111111111';
const NEW = '0x2222222222222222222222222222222222222222';
const SAVED = JSON.stringify({
   state: {
      connections: {
         __type: 'Map',
         value: [
            ['old', { accounts: [OLD], chainId: 8453, connector: { id: 'metaMaskSDK', name: 'MetaMask', type: 'metaMask', uid: 'old' } }]
         ]
      },
      chainId: 8453,
      current: 'old'
   },
   version: 2
});

const open = async () => {
   vi.resetModules();
   const { config } = await import('@/config/wagmiConfig');
   await vi.waitFor(() => expect(config._internal.store.persist.hasHydrated()).toBe(true));
   return config;
};
type Config = Awaited<ReturnType<typeof open>>;
const pay = (config: Config) =>
   writeContract(config, { address: OLD, abi: erc20Abi, functionName: 'transfer', args: [NEW, 1n], chainId: 8453 as never });
const wallet = (config: Config, features = {}) => config._internal.connectors.setup(mock({ accounts: [NEW], features }));

describe('a wallet kept from an earlier visit', () => {
   beforeEach(() => {
      localStorage.clear();
      localStorage.setItem('wagmi.store', SAVED);
   });

   it('is really dropped, so paying asks to connect and does not crash', async () => {
      const config = await open();
      expect(config.state.connections.size).toBe(0);
      expect(config.state.current).toBeNull();
      await expect(pay(config)).rejects.toThrow('Connector not connected');
   });

   it('does not come back as "connected" when they cancel connecting', async () => {
      const config = await open();
      await expect(connect(config, { connector: wallet(config, { connectError: true }) })).rejects.toThrow();
      expect(getAccount(config)).toMatchObject({ status: 'disconnected', address: undefined });
   });

   it('does not stand in the way of a new wallet, and is not what is left after disconnecting it', async () => {
      const config = await open();
      await connect(config, { connector: wallet(config) });
      expect(getAccount(config)).toMatchObject({ status: 'connected', address: NEW });
      expect(typeof getAccount(config).connector?.getChainId).toBe('function');
      await disconnect(config);
      expect(getAccount(config)).toMatchObject({ status: 'disconnected', address: undefined });
   });
});
