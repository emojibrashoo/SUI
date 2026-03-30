import { useMemo, useState } from 'react'
import {
  ConnectButton,
  useCurrentAccount,
  useSignTransaction,
  useSuiClient,
  useSuiClientContext,
} from '@mysten/dapp-kit'
import { Transaction } from '@mysten/sui/transactions'
import { fromBase64, toBase64 } from '@mysten/sui/utils'
import { sponsorSign, validateAuth } from './gasStationClient'
import './App.css'

const DEFAULT_PACKAGE_ID =
  '0x9bbca3ac269144c4629c4f24c398d78b50b235bc45c0020c6de87e5255391ce3'

function App() {
  const account = useCurrentAccount()
  const suiClient = useSuiClient()
  const { network } = useSuiClientContext()
  const { mutateAsync: signTransaction, isPending: isSigning } = useSignTransaction()

  const [packageId, setPackageId] = useState(DEFAULT_PACKAGE_ID)
  const [moduleName, setModuleName] = useState('testnet_nft')
  const [name, setName] = useState('Test NFT')
  const [description, setDescription] = useState('Minted from simple dapp')
  const [url, setUrl] = useState('https://example.com/nft.png')
  const [digest, setDigest] = useState('')
  const [error, setError] = useState('')
  const [apiMessage, setApiMessage] = useState('')
  const [isWorking, setIsWorking] = useState(false)

  const target = useMemo(
    () => `${packageId}::${moduleName}::mint_to_sender`,
    [packageId, moduleName],
  )

  const requestedCall = useMemo(
    () => ({
      package: packageId,
      module: moduleName,
      function: 'mint_to_sender',
    }),
    [moduleName, packageId],
  )

  const currentNetwork = network === 'mainnet' ? 'mainnet' : 'testnet'

  const mintNft = async () => {
    if (!account?.address) {
      setError('Connect a wallet first.')
      return
    }

    setError('')
    setDigest('')
    setApiMessage('')
    setIsWorking(true)

    try {
      const tx = new Transaction()
      tx.setSender(account.address)
      tx.moveCall({
        target,
        arguments: [
          tx.pure.string(name),
          tx.pure.string(description),
          tx.pure.string(url),
        ],
      })

      const kindBytes = await tx.build({
        client: suiClient,
        onlyTransactionKind: true,
      })

      if (import.meta.env.DEV) {
        console.log('[dapp] Built transaction kind bytes', {
          target,
          sender: account.address,
          network: currentNetwork,
        })
      }

      const sponsored = await sponsorSign({
        transactionKind: toBase64(kindBytes),
        sender: account.address,
        requestedCalls: [requestedCall],
        network: currentNetwork,
        idempotencyKey: crypto.randomUUID(),
      })

      if (import.meta.env.DEV) {
        console.log('[dapp] Sponsor sign success', {
          hasTransactionBytes: Boolean(sponsored.transactionBytes),
          hasSponsorSignature: Boolean(sponsored.sponsorSignature),
        })
      }

      const userSigned = await signTransaction({
        transaction: sponsored.transactionBytes,
      })

      const execution = await suiClient.core.executeTransaction({
        transaction: fromBase64(sponsored.transactionBytes),
        signatures: [sponsored.sponsorSignature, userSigned.signature],
        include: {
          effects: true,
          events: true,
          transaction: true,
        },
      })

      const txResult =
        execution.$kind === 'Transaction' ? execution.Transaction : execution.FailedTransaction

      setDigest(txResult.digest)
    } catch (mintError) {
      setError(
        mintError instanceof Error
          ? mintError.message
          : 'Sponsored mint transaction failed.',
      )
    } finally {
      setIsWorking(false)
    }
  }

  const testGasStationAuth = async () => {
    setError('')
    setApiMessage('')
    setIsWorking(true)

    try {
      const result = await validateAuth({ sender: account?.address ?? null })
      setApiMessage(`Auth response: ${JSON.stringify(result)}`)
    } catch (authError) {
      setError(authError instanceof Error ? authError.message : 'Auth test failed.')
    } finally {
      setIsWorking(false)
    }
  }

  const testSponsorSignDryPayload = async () => {
    setError('')
    setApiMessage('')
    setIsWorking(true)

    try {
      const drySender =
        account?.address ??
        '0x0000000000000000000000000000000000000000000000000000000000000000'

      const result = await sponsorSign({
        transactionKind: 'AA==',
        sender: drySender,
        requestedCalls: [requestedCall],
        network: currentNetwork,
        idempotencyKey: crypto.randomUUID(),
      })

      setApiMessage(
        `Sponsor sign dry response: ${JSON.stringify({
          transactionBytes: result.transactionBytes.slice(0, 20) + '...',
          sponsorSignature: result.sponsorSignature.slice(0, 20) + '...',
        })}`,
      )
    } catch (sponsorError) {
      setError(
        sponsorError instanceof Error
          ? sponsorError.message
          : 'Sponsor sign dry payload test failed.',
      )
    } finally {
      setIsWorking(false)
    }
  }

  return (
    <main className="container">
      <h1>Sui NFT Mint Tester</h1>
      <p className="subtitle">Sponsored mint via Gas Station backend</p>

      <div className="row">
        <span>Wallet:</span>
        <ConnectButton />
      </div>

      <label>
        Package ID
        <input
          value={packageId}
          onChange={(event) => setPackageId(event.target.value.trim())}
          placeholder="0x..."
        />
      </label>

      <label>
        Module name
        <input
          value={moduleName}
          onChange={(event) => setModuleName(event.target.value.trim())}
          placeholder="testnet_nft"
        />
      </label>

      <label>
        Name
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="My Test NFT"
        />
      </label>

      <label>
        Description
        <input
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          placeholder="Short NFT description"
        />
      </label>

      <label>
        URL
        <input
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          placeholder="https://..."
        />
      </label>

      <p className="target">Target: {target}</p>
      <p className="target">Network: {currentNetwork}</p>

      <button
        type="button"
        onClick={mintNft}
        disabled={isWorking || isSigning || !account}
      >
        {isWorking || isSigning ? 'Processing...' : 'Mint NFT (Sponsored)'}
      </button>

      <div className="actions">
        <button type="button" onClick={testGasStationAuth} disabled={isWorking}>
          Test Gas Station Auth
        </button>
        <button type="button" onClick={testSponsorSignDryPayload} disabled={isWorking}>
          Test Sponsor Sign (dry payload)
        </button>
      </div>

      {digest && <p className="success">Success digest: {digest}</p>}
      {apiMessage && <p className="info">{apiMessage}</p>}
      {error && <p className="error">{error}</p>}
    </main>
  )
}

export default App
