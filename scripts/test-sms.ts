import { sendSms } from '../src/services/sms-service';

async function main() {
  const phone = process.argv[2];
  const message = process.argv[3] || 'Test SMS from ProspectPlus localhost!';

  if (!phone) {
    console.log('\nUsage: npx tsx --env-file=.env.local scripts/test-sms.ts <phone_number> [message]\n');
    console.log('Examples:');
    console.log('  npx tsx --env-file=.env.local scripts/test-sms.ts 0412345678');
    console.log('  npx tsx --env-file=.env.local scripts/test-sms.ts "+61412345678" "Hello from local!"');
    process.exit(1);
  }

  console.log(`\nInitiating test SMS dispatch...`);
  console.log(`Recipient: ${phone}`);
  console.log(`Message:   "${message}"`);

  const result = await sendSms(phone, message);
  console.log('\nDispatch Result:');
  console.log(JSON.stringify(result, null, 2));

  if (result.success) {
    console.log('\n✅ Success! SMS successfully delivered via MailPlus API.');
  } else {
    console.log('\n❌ Failed:', result.message);
  }
}

main().catch(err => {
  console.error('\n❌ Execution error:', err);
  process.exit(1);
});
