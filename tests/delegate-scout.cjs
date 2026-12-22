// Select the shield's delegated mode in workflows that expect routine writes
// to complete without a review step. The browser context is isolated per test.
module.exports=async function delegateScout(page){
  await page.locator('#assistant-approval-menu input[value="auto"]').evaluate(option=>option.click());
  await page.locator('#assistant-approval-mode').filter({hasText:'Approve for me'}).waitFor({state:'attached'});
};
