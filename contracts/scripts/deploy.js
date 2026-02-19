const hre = require('hardhat');

async function main() {
  const [deployer] = await hre.ethers.getSigners();
  const feedAddress = process.env.CHAINLINK_ETH_USD_FEED;

  if (!feedAddress) {
    throw new Error('CHAINLINK_ETH_USD_FEED is required');
  }

  console.log(`Deploying with ${deployer.address}`);

  const ProcurementOrder = await hre.ethers.getContractFactory('ProcurementOrder');
  const contract = await ProcurementOrder.deploy(deployer.address, feedAddress);
  await contract.waitForDeployment();

  console.log(`ProcurementOrder deployed to ${contract.target}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
